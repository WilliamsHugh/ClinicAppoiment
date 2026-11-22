export function success<T>(data: T) {
  return { success: true, data };
}

export function error(code: string, message: string, details: unknown[] = []) {
  return { success: false, error: { code, message, details } };
}


export function fail(res: import("express").Response, status: number, code: string, message: string, details: unknown[] = []) {
  return res.status(status).json(error(code, message, details));
}
