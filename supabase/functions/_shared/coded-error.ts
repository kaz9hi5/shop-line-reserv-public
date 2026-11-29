export class CodedError extends Error {
  readonly code: string;
  readonly params?: Record<string, string | number>;
  readonly status: number;

  constructor(
    code: string,
    options?: { params?: Record<string, string | number>; status?: number }
  ) {
    super(code);
    this.name = "CodedError";
    this.code = code;
    this.params = options?.params;
    this.status = options?.status ?? 400;
  }
}

export function asCodedError(error: unknown): CodedError | null {
  if (error instanceof CodedError) return error;
  return null;
}
