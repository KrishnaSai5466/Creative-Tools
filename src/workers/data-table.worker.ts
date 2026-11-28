import { readSheet } from "read-excel-file/web-worker";
import writeXlsxFile, { type SheetData } from "write-excel-file/universal";
import { parseCsv, serializeCsv } from "@/lib/csv-core";
import { toTransferableBuffer, type WorkerResponse } from "@/lib/worker-types";

interface DataTablePayload {
  fileName: string;
  buffer: ArrayBuffer;
  targetFormat: "csv" | "xlsx" | "json";
}

const workerScope = self as unknown as {
  onmessage: ((ev: MessageEvent<DataTablePayload>) => void) | null;
  postMessage: (msg: WorkerResponse, transfer?: Transferable[]) => void;
};

workerScope.onmessage = async (event) => {
  try {
    const { fileName, buffer, targetFormat } = event.data;
    const ext = fileName.split(".").pop()?.toLowerCase() ?? "";
    workerScope.postMessage({ type: "progress", percent: 25, stage: `Reading ${ext.toUpperCase()} dataset...` });

    let rows: unknown[][] = [];

    if (ext === "xlsx") {
      const sheetRows = await readSheet(buffer);
      rows = sheetRows.map((r) => r.map((c) => (c instanceof Date ? c.toISOString() : c)));
    } else if (ext === "json") {
      const parsed = JSON.parse(new TextDecoder("utf-8").decode(buffer));
      if (!Array.isArray(parsed)) {
        throw new Error("JSON table must be an array of objects or an array of rows.");
      }
      if (parsed.length > 0 && Array.isArray(parsed[0])) {
        rows = parsed as unknown[][];
      } else if (parsed.length > 0 && typeof parsed[0] === "object" && parsed[0] !== null) {
        const headers = Array.from(
          new Set(parsed.flatMap((item) => (item && typeof item === "object" ? Object.keys(item) : [])))
        );
        rows = [
          headers,
          ...parsed.map((item) =>
            headers.map((h) => (item && typeof item === "object" ? (item as Record<string, unknown>)[h] ?? "" : ""))
          ),
        ];
      }
    } else {
      rows = parseCsv(new TextDecoder("utf-8").decode(buffer));
    }

    if (rows.length === 0) throw new Error("No rows found in this dataset.");

    workerScope.postMessage({
      type: "progress",
      percent: 70,
      stage: `Converting ${rows.length} rows to ${targetFormat.toUpperCase()}...`,
    });

    const base = fileName.replace(/\.[^/.]+$/, "");

    if (targetFormat === "csv") {
      const outBuf = toTransferableBuffer(new TextEncoder().encode(serializeCsv(rows)));
      workerScope.postMessage(
        {
          type: "success",
          fileName: `${base}.csv`,
          mimeType: "text/csv",
          buffer: outBuf,
          meta: { rows: rows.length },
        },
        [outBuf]
      );
      return;
    }

    if (targetFormat === "json") {
      const [headers, ...body] = rows;
      const headerKeys = headers.map((h, i) => String(h ?? `col_${i + 1}`) || `col_${i + 1}`);
      const objects = body.map((r) => {
        const obj: Record<string, unknown> = {};
        headerKeys.forEach((k, idx) => {
          obj[k] = r[idx] ?? null;
        });
        return obj;
      });
      const outBuf = toTransferableBuffer(
        new TextEncoder().encode(JSON.stringify(objects, null, 2))
      );
      workerScope.postMessage(
        {
          type: "success",
          fileName: `${base}.json`,
          mimeType: "application/json",
          buffer: outBuf,
          meta: { records: objects.length },
        },
        [outBuf]
      );
      return;
    }

    // Write XLSX via write-excel-file/universal
    const sheetData: SheetData = rows.map((r) =>
      r.map((val) => {
        if (typeof val === "number" || typeof val === "boolean") return { value: val };
        if (val === null || val === undefined) return { value: "" };
        return { value: String(val) };
      })
    );
    const xlsxBlob = await writeXlsxFile(sheetData).toBlob();
    const outBuf = await xlsxBlob.arrayBuffer();
    workerScope.postMessage(
      {
        type: "success",
        fileName: `${base}.xlsx`,
        mimeType: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
        buffer: outBuf,
        meta: { rows: rows.length },
      },
      [outBuf]
    );
  } catch (err) {
    workerScope.postMessage({
      type: "error",
      message: err instanceof Error ? err.message : "Failed to convert tabular file.",
    });
  }
};
