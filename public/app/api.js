/** An answer that is not good. `code` is the name of the error on the server. */
export class ApiError extends Error {
  /** @param {string} code @param {string} message */
  constructor(code, message) {
    super(message);
    this.code = code;
  }
}

/**
 * @param {"GET" | "POST" | "PUT" | "DELETE"} method
 * @param {string} path
 * @param {object} [body] A Blob goes out as it is. All else goes out as JSON.
 * @returns {Promise<any>}
 */
export async function call(method, path, body) {
  /** @type {Response} */
  let response;
  try {
    response = await fetch(`/api${path}`, {
      method,
      ...(body instanceof Blob && { headers: { "content-type": body.type }, body }),
      ...(body && !(body instanceof Blob) && { headers: { "content-type": "application/json" }, body: JSON.stringify(body) }),
    });
  } catch {
    throw new ApiError("Offline", "There is no connection. Check it and try again.");
  }
  if (response.status === 204) return undefined;
  const answer = await response.json().catch(() => undefined);
  if (response.ok) return answer;
  throw new ApiError(answer?.error?.code ?? "ServerError", answer?.error?.message ?? "Something went wrong. Try again later.");
}
