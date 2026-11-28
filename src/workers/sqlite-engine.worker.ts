import initSqlJs, { type SqlJsStatic } from "sql.js";
import { parquetMetadata, parquetReadObjects, parquetSchema } from "hyparquet";
import { serializeCsv } from "@/lib/csv-core";
import { toTransferableBuffer, type WorkerResponse } from "@/lib/worker-types";

interface SqlitePayload {
  action: string;
  files: { name: string; type: string; buffer: ArrayBuffer }[];
  sqlQuery?: string;
  tableName?: string;
  outputFormat?: "csv" | "json";
}

const workerScope = self as unknown as {
  onmessage: ((ev: MessageEvent<SqlitePayload>) => void) | null;
  postMessage: (msg: WorkerResponse, transfer?: Transferable[]) => void;
};

const enc = new TextEncoder();
let sqlPromise: Promise<SqlJsStatic> | null = null;

async function getSqlEngine(): Promise<SqlJsStatic> {
  if (!sqlPromise) {
    sqlPromise = initSqlJs({
      locateFile: () => `${self.location.origin}/sql-wasm.wasm`,
    }).catch((err) => {
      sqlPromise = null;
      throw err;
    });
  }
  return sqlPromise;
}

function isSafeReadOnlySql(sql: string): boolean {
  const cleaned = sql.replace(/--.*$/gm, "").replace(/\/\*[\s\S]*?\*\//g, "").trim().toUpperCase();
  if (!cleaned) return true;
  if (/\b(DROP|DELETE|INSERT|UPDATE|ALTER|CREATE|ATTACH|DETACH|VACUUM|PRAGMA\s+WRITABLE_SCHEMA)\b/.test(cleaned)) {
    return false;
  }
  return /^(SELECT|WITH|EXPLAIN|PRAGMA)\b/.test(cleaned);
}

function safeJson(data: unknown): string {
  return (
    JSON.stringify(
      data,
      (_key, val) => {
        if (typeof val === "bigint") return val.toString();
        if (val instanceof Uint8Array) return `<${val.length} bytes>`;
        return val;
      },
      2
    ) + "\n"
  );
}

workerScope.onmessage = async (event) => {
  try {
    const { files, sqlQuery = "", tableName = "", outputFormat = "csv" } = event.data;
    if (!files || files.length === 0) throw new Error("Drop a SQLite (.db/.sqlite) or Parquet (.parquet) file.");
    const f0 = files[0];
    const base = f0.name.replace(/\.[^/.]+$/, "");
    const lower = f0.name.toLowerCase();

    workerScope.postMessage({ type: "progress", percent: 25, stage: `Opening ${f0.name}...` });

    if (lower.endsWith(".parquet")) {
      const asyncBuf = {
        byteLength: f0.buffer.byteLength,
        slice: async (start: number, end?: number) => f0.buffer.slice(start, end),
      };
      const meta = parquetMetadata(f0.buffer);
      const schema = parquetSchema(meta);
      const rows = await parquetReadObjects({ file: asyncBuf, rowStart: 0, rowEnd: 5000 });

      if (outputFormat === "json") {
        const outBuf = toTransferableBuffer(
          enc.encode(safeJson({ fileName: f0.name, rowCount: rows.length, schema: schema.children.map((c) => c.element.name), rows }))
        );
        workerScope.postMessage(
          { type: "success", fileName: `${base}.json`, mimeType: "application/json", buffer: outBuf, meta: { rows: rows.length } },
          [outBuf]
        );
        return;
      }

      const headers = rows.length ? Object.keys(rows[0]) : schema.children.map((c) => c.element.name);
      const csvRows: unknown[][] = [
        headers,
        ...rows.map((r) => headers.map((h) => (typeof r[h] === "bigint" ? r[h].toString() : r[h] ?? ""))),
      ];
      const outBuf = toTransferableBuffer(enc.encode(serializeCsv(csvRows)));
      workerScope.postMessage(
        { type: "success", fileName: `${base}.csv`, mimeType: "text/csv", buffer: outBuf, meta: { rows: rows.length } },
        [outBuf]
      );
      return;
    }

    const SQL = await getSqlEngine();
    const db = new SQL.Database(new Uint8Array(f0.buffer));
    try {
      const tableRes = db.exec(
        "SELECT name FROM sqlite_master WHERE type IN ('table','view') AND name NOT LIKE 'sqlite_%' ORDER BY name;"
      );
      const tableNames = (tableRes[0]?.values ?? []).map((r) => String(r[0]));
      if (tableNames.length === 0) throw new Error("No tables or views found in SQLite database.");

      const trimmedQuery = sqlQuery.trim();
      if (trimmedQuery && !isSafeReadOnlySql(trimmedQuery)) {
        throw new Error("Only read-only SELECT / WITH / PRAGMA / EXPLAIN queries are permitted.");
      }

      const targetTable =
        tableName.trim() && tableNames.includes(tableName.trim()) ? tableName.trim() : tableNames[0];
      const query = trimmedQuery || `SELECT * FROM "${targetTable.replace(/"/g, '""')}" LIMIT 5000;`;
      const resultSets = db.exec(query);
      const firstSet = resultSets[0] ?? { columns: [], values: [] };

      if (outputFormat === "json") {
        const records = firstSet.values.map((row) => {
          const obj: Record<string, unknown> = {};
          firstSet.columns.forEach((col, i) => {
            obj[col] = row[i];
          });
          return obj;
        });
        const outBuf = toTransferableBuffer(
          enc.encode(
            safeJson({
              fileName: f0.name,
              tables: tableNames,
              activeTable: targetTable,
              rowCount: records.length,
              rows: records,
            })
          )
        );
        workerScope.postMessage(
          { type: "success", fileName: `${base}.json`, mimeType: "application/json", buffer: outBuf, meta: { tables: tableNames.length, rows: records.length } },
          [outBuf]
        );
        return;
      }

      const csvRows: unknown[][] = [firstSet.columns, ...firstSet.values];
      const outBuf = toTransferableBuffer(enc.encode(serializeCsv(csvRows)));
      workerScope.postMessage(
        { type: "success", fileName: `${base}-${targetTable}.csv`, mimeType: "text/csv", buffer: outBuf, meta: { tables: tableNames.length, rows: firstSet.values.length } },
        [outBuf]
      );
    } finally {
      db.close();
    }
  } catch (err) {
    workerScope.postMessage({
      type: "error",
      message: err instanceof Error ? err.message : "SQLite / Parquet export failed.",
    });
  }
};

