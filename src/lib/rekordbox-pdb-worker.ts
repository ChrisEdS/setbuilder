import { parseRekordboxPdb } from "./rekordbox-pdb";

export type PdbWorkerRequest = {
  id: number;
  buffer: ArrayBuffer;
};

export type PdbWorkerResponse = {
  id: number;
  library?: ReturnType<typeof parseRekordboxPdb>;
  error?: string;
};

type WorkerScope = {
  onmessage: ((event: MessageEvent<PdbWorkerRequest>) => void) | null;
  postMessage(message: unknown, transfer?: Transferable[]): void;
};

const scope = globalThis as unknown as WorkerScope;

scope.onmessage = (event) => {
  const request = event.data;
  try {
    const library = parseRekordboxPdb(request.buffer);
    scope.postMessage({ id: request.id, library } satisfies PdbWorkerResponse);
  } catch (error) {
    scope.postMessage({
      id: request.id,
      error: error instanceof Error ? error.message : "pdb",
    } satisfies PdbWorkerResponse);
  }
};
