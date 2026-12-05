import { useCallback, useEffect, useRef, useState } from "react";
import type { MailMetadata } from "../../../shared/mailApi";
import { fetchMetadata } from "../api/mailApi";
import type { ScanStatus } from "../lib/deleteTargets";
import { type FetchMetadataBatch, scanMetadata } from "../lib/metadataScan";

export interface MetadataScanState {
  status: ScanStatus;
  mails: MailMetadata[];
  scanned: number;
  notFound: number;
  error?: string;
}

const INITIAL_STATE: MetadataScanState = { status: "idle", mails: [], scanned: 0, notFound: 0 };

export function useMetadataScan(
  ids: readonly string[],
  autoStart: boolean,
  fetchBatch: FetchMetadataBatch = fetchMetadata
) {
  const [state, setState] = useState<MetadataScanState>(INITIAL_STATE);
  const controllerRef = useRef<AbortController | null>(null);

  const start = useCallback(() => {
    controllerRef.current?.abort();
    const controller = new AbortController();
    controllerRef.current = controller;
    setState({ ...INITIAL_STATE, status: "scanning" });

    scanMetadata(ids, fetchBatch, controller.signal, (result, scanned) => {
      setState((prev) => ({
        ...prev,
        mails: [...prev.mails, ...result.mails],
        scanned,
        notFound: prev.notFound + result.notFound.length,
      }));
    })
      .then(() => {
        if (!controller.signal.aborted) setState((prev) => ({ ...prev, status: "done" }));
      })
      .catch((err: unknown) => {
        if (controller.signal.aborted) return;
        setState((prev) => ({
          ...prev,
          status: "error",
          error: err instanceof Error ? err.message : String(err),
        }));
      });
  }, [ids, fetchBatch]);

  const cancel = useCallback(() => {
    controllerRef.current?.abort();
    setState((prev) => (prev.status === "scanning" ? { ...prev, status: "cancelled" } : prev));
  }, []);

  // アンマウント時は状態を更新せずに取得だけ止める
  useEffect(() => {
    if (autoStart) start();
    return () => controllerRef.current?.abort();
  }, [autoStart, start]);

  return { ...state, start, cancel };
}
