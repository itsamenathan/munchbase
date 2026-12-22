import { appendCsrfToken } from "./csrf-client";
import type { EditConflict } from "./entry-edit";

export type MutationResponse =
  | { ok: true; redirectTo: string; photoId?: number; checkInId?: number }
  | { ok: false; code: string; message: string; redirectTo: string; conflicts?: EditConflict[] };

export class MutationTransportError extends Error {
  constructor(public readonly status: number, message = "Munchbase could not reach the server.") {
    super(message);
    this.name = "MutationTransportError";
  }
}

export type MutationOptions = {
  /** Lets the request finish if the page closes while it is still running. */
  keepalive?: boolean;
};

export async function submitMutationData(formData: FormData, { keepalive }: MutationOptions = {}): Promise<MutationResponse> {
  appendCsrfToken(formData);
  const response = await fetch("/mutate", {
    method: "POST",
    body: formData,
    keepalive,
    headers: { Accept: "application/json" },
  });
  try {
    return await response.json() as MutationResponse;
  } catch {
    throw new MutationTransportError(response.status);
  }
}
