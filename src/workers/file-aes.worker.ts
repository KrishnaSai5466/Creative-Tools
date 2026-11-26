import { toTransferableBuffer, type WorkerResponse } from "@/lib/worker-types";

interface FileAesPayload {
  fileName: string;
  buffer: ArrayBuffer;
  mode: "encrypt" | "decrypt";
  password: string;
}

const MAGIC = new TextEncoder().encode("CTAES256");
const PBKDF2_ITERATIONS = 200_000;

const workerScope = self as unknown as {
  onmessage: ((ev: MessageEvent<FileAesPayload>) => void) | null;
  postMessage: (msg: WorkerResponse, transfer?: Transferable[]) => void;
};

async function deriveKey(password: string, salt: Uint8Array, usage: KeyUsage[]): Promise<CryptoKey> {
  const keyMaterial = await crypto.subtle.importKey(
    "raw",
    new TextEncoder().encode(password),
    "PBKDF2",
    false,
    ["deriveKey"]
  );
  return crypto.subtle.deriveKey(
    {
      name: "PBKDF2",
      salt: salt as Uint8Array<ArrayBuffer>,
      iterations: PBKDF2_ITERATIONS,
      hash: "SHA-256",
    },
    keyMaterial,
    { name: "AES-GCM", length: 256 },
    false,
    usage
  );
}

workerScope.onmessage = async (event) => {
  try {
    const { fileName, buffer, mode, password } = event.data;
    if (!password || password.length === 0) {
      throw new Error("Enter a password for AES-256-GCM encryption/decryption.");
    }

    if (mode === "encrypt") {
      workerScope.postMessage({ type: "progress", percent: 25, stage: "Deriving AES-256-GCM key (PBKDF2)..." });
      const salt = crypto.getRandomValues(new Uint8Array(16));
      const iv = crypto.getRandomValues(new Uint8Array(12));
      const key = await deriveKey(password, salt, ["encrypt"]);

      const nameBytes = new TextEncoder().encode(fileName);
      const plainBytes = new Uint8Array(buffer);
      const payload = new Uint8Array(4 + nameBytes.length + plainBytes.length);
      new DataView(payload.buffer).setUint32(0, nameBytes.length, false);
      payload.set(nameBytes, 4);
      payload.set(plainBytes, 4 + nameBytes.length);

      workerScope.postMessage({ type: "progress", percent: 65, stage: "Encrypting file in RAM..." });
      const cipherBuf = await crypto.subtle.encrypt({ name: "AES-GCM", iv }, key, payload);
      const cipherBytes = new Uint8Array(cipherBuf);

      const out = new Uint8Array(MAGIC.length + 1 + salt.length + iv.length + cipherBytes.length);
      let offset = 0;
      out.set(MAGIC, offset);
      offset += MAGIC.length;
      out[offset++] = 1; // format v1
      out.set(salt, offset);
      offset += salt.length;
      out.set(iv, offset);
      offset += iv.length;
      out.set(cipherBytes, offset);

      const outBuf = toTransferableBuffer(out);
      workerScope.postMessage(
        {
          type: "success",
          fileName: `${fileName}.ctenc`,
          mimeType: "application/octet-stream",
          buffer: outBuf,
          meta: { cipher: "AES-256-GCM", kdf: "PBKDF2-SHA256" },
        },
        [outBuf]
      );
      return;
    }

    // Decrypt mode
    const bytes = new Uint8Array(buffer);
    const minLen = MAGIC.length + 1 + 16 + 12 + 16;
    if (bytes.length < minLen || !MAGIC.every((b, idx) => bytes[idx] === b)) {
      throw new Error("Invalid encrypted container. Expected a .ctenc file created with Creative Tools.");
    }

    let offset = MAGIC.length;
    const version = bytes[offset++];
    if (version !== 1) throw new Error(`Unsupported .ctenc version (${version}).`);

    const salt = bytes.slice(offset, offset + 16);
    offset += 16;
    const iv = bytes.slice(offset, offset + 12);
    offset += 12;
    const cipherBytes = bytes.slice(offset);

    workerScope.postMessage({ type: "progress", percent: 35, stage: "Deriving key & verifying auth tag..." });
    const key = await deriveKey(password, salt, ["decrypt"]);

    let plainBuf: ArrayBuffer;
    try {
      plainBuf = await crypto.subtle.decrypt({ name: "AES-GCM", iv }, key, cipherBytes);
    } catch {
      throw new Error("Decryption failed — incorrect password or corrupted file.");
    }

    const plainBytes = new Uint8Array(plainBuf);
    const nameLen = new DataView(plainBuf).getUint32(0, false);
    const restoredName =
      nameLen > 0 && 4 + nameLen <= plainBytes.length
        ? new TextDecoder().decode(plainBytes.slice(4, 4 + nameLen))
        : fileName.replace(/\.ctenc$/i, "") || "decrypted-file";
    const fileData = plainBytes.slice(4 + nameLen);
    const outBuf = toTransferableBuffer(fileData);

    workerScope.postMessage(
      {
        type: "success",
        fileName: restoredName,
        mimeType: "application/octet-stream",
        buffer: outBuf,
        meta: { restoredFile: restoredName },
      },
      [outBuf]
    );
  } catch (err) {
    workerScope.postMessage({
      type: "error",
      message: err instanceof Error ? err.message : "AES-256 operation failed.",
    });
  }
};
