"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import type { WorkerResponse } from "@/lib/worker-types";

export interface WorkerResult {
  blob: Blob;
  url: string;
  fileName: string;
  meta?: Record<string, string | number>;
}

export function useToolWorker() {
  const workerRef = useRef<Worker | null>(null);
  const resultUrlRef = useRef<string | null>(null);
  const clientAbortRef = useRef<(() => void) | null>(null);
  const [status, setStatus] = useState<"idle" | "running" | "done" | "error">("idle");
  const [progress, setProgress] = useState(0);
  const [stage, setStage] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<WorkerResult | null>(null);
  const [canStopClientTask, setCanStopClientTask] = useState(false);

  const cleanupWorker = useCallback(() => {
    workerRef.current?.terminate();
    workerRef.current = null;
    clientAbortRef.current = null;
    setCanStopClientTask(false);
  }, []);

  const revokeUrl = useCallback(() => {
    if (resultUrlRef.current) {
      URL.revokeObjectURL(resultUrlRef.current);
      resultUrlRef.current = null;
    }
  }, []);

  useEffect(() => {
    return () => {
      cleanupWorker();
      revokeUrl();
    };
  }, [cleanupWorker, revokeUrl]);

  const run = useCallback(
    (
      createWorker: () => Worker,
      payload: unknown,
      transferables: Transferable[] = [],
      onComplete?: (res: WorkerResult) => void
    ) => {
      cleanupWorker();
      revokeUrl();

      setStatus("running");
      setProgress(5);
      setStage("Booting local Web Worker...");
      setError(null);
      setResult(null);

      const worker = createWorker();
      workerRef.current = worker;

      worker.onmessage = (event: MessageEvent<WorkerResponse>) => {
        const msg = event.data;
        if (msg.type === "progress") {
          setProgress(msg.percent);
          setStage(msg.stage);
        } else if (msg.type === "success") {
          const blob = new Blob([msg.buffer], { type: msg.mimeType });
          const url = URL.createObjectURL(blob);
          resultUrlRef.current = url;
          const finalRes: WorkerResult = {
            blob,
            url,
            fileName: msg.fileName,
            meta: msg.meta,
          };
          setResult(finalRes);
          setProgress(100);
          setStage("Done — 0 bytes uploaded");
          setStatus("done");
          cleanupWorker();
          onComplete?.(finalRes);
        } else if (msg.type === "error") {
          setError(msg.message);
          setStatus("error");
          cleanupWorker();
        }
      };

      worker.onerror = (err) => {
        setError(err.message || "Unexpected local worker failure.");
        setStatus("error");
        cleanupWorker();
      };

      worker.postMessage(payload, transferables);
    },
    [cleanupWorker, revokeUrl]
  );

  const runClientTask = useCallback(
    async (
      executor: (helpers: {
        setStage: (s: string, pct: number) => void;
        registerAbort: (fn: () => void) => void;
      }) => Promise<WorkerResult>,
      onComplete?: (res: WorkerResult) => void
    ) => {
      cleanupWorker();
      revokeUrl();
      setStatus("running");
      setProgress(10);
      setStage("Running locally in browser memory...");
      setError(null);
      setResult(null);

      try {
        const res = await executor({
          setStage: (s, pct) => {
            setStage(s);
            setProgress(pct);
          },
          registerAbort: (fn) => {
            clientAbortRef.current = fn;
            setCanStopClientTask(true);
          },
        });
        resultUrlRef.current = res.url;
        setResult(res);
        setProgress(100);
        setStage("Done — 0 bytes uploaded");
        setStatus("done");
        clientAbortRef.current = null;
        setCanStopClientTask(false);
        onComplete?.(res);
      } catch (err) {
        setError(err instanceof Error ? err.message : "Local media task failed.");
        setStatus("error");
        clientAbortRef.current = null;
        setCanStopClientTask(false);
      }
    },
    [cleanupWorker, revokeUrl]
  );

  const stopClientTask = useCallback(() => {
    clientAbortRef.current?.();
  }, []);

  const setClientError = useCallback((msg: string) => {
    cleanupWorker();
    setError(msg);
    setStatus("error");
  }, [cleanupWorker]);

  const reset = useCallback(() => {
    cleanupWorker();
    revokeUrl();
    setStatus("idle");
    setProgress(0);
    setStage("");
    setError(null);
    setResult(null);
  }, [cleanupWorker, revokeUrl]);

  return {
    run,
    runClientTask,
    stopClientTask,
    canStopClientTask,
    setClientError,
    reset,
    status,
    progress,
    stage,
    error,
    result,
  };
}
