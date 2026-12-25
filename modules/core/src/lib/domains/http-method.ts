/** The safe methods of HTTP (RFC 9110, section 9.2.1) that a step or a page of this instance sends: a request of one reads what a route holds. */
export const HTTP_SAFE_METHODS = ["GET", "HEAD"] as const;

/** Whether `method` is one of HTTP_SAFE_METHODS, in any case. */
export const isSafeMethod = (method: string): boolean => HTTP_SAFE_METHODS.some((safe) => safe === method.toUpperCase());
