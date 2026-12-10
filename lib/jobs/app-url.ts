/** The public origin for ticks and email links: APP_URL if set, else the origin the request came in on. */
export const appUrlFor = (request: Request) => (process.env.APP_URL || new URL(request.url).origin).replace(/\/$/, "");
