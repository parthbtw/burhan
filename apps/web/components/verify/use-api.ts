"use client";

import { useCallback, useEffect, useState } from "react";
import { ApiError, apiGet } from "@/lib/client/api";
import type { DirectoryEntity } from "@/lib/contracts";

interface ApiState<T> {
  path: string | null;
  data: T | null;
  error: ApiError | null;
}

export interface ApiResult<T> {
  data: T | null;
  // The last data that loaded, kept on screen while a new search is on its way.
  previous: T | null;
  error: ApiError | null;
  loading: boolean;
  retry: () => void;
}

// One GET, with loading and error states and a retry. A newer request cancels an older one.
export function useApi<T>(path: string | null): ApiResult<T> {
  const [state, setState] = useState<ApiState<T>>({ path: null, data: null, error: null });
  const [last, setLast] = useState<T | null>(null);
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    if (path === null) return;
    const controller = new AbortController();
    apiGet<T>(path, controller.signal)
      .then((data) => {
        setState({ path, data, error: null });
        setLast(data);
      })
      .catch((caught: unknown) => {
        if (controller.signal.aborted) return;
        const error =
          caught instanceof ApiError ? caught : new ApiError("INTERNAL", "Something went wrong.", 500);
        setState({ path, data: null, error });
      });
    return () => controller.abort();
  }, [path, attempt]);

  const retry = useCallback(() => {
    setState({ path: null, data: null, error: null });
    setAttempt((count) => count + 1);
  }, []);

  const current = state.path === path;
  return {
    data: current ? state.data : null,
    previous: last,
    error: current ? state.error : null,
    loading: path !== null && !current,
    retry,
  };
}

// Registry details for one entity: the source and the date behind each official channel.
export function useEntity(slug: string | null | undefined): ApiResult<DirectoryEntity> {
  return useApi<DirectoryEntity>(slug ? `/api/directory/${encodeURIComponent(slug)}` : null);
}
