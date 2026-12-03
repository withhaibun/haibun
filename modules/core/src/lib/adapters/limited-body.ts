/**
 * Reads a body to a stated size. A request another party sends and a response another party returns each state their own length, so
 * a body is read piece by piece and its read ends at the first piece past the limit.
 */

/** What holds a body: a request or a response, by its stated length and its stream. */
type TBodied = {
	headers: { get(name: string): string | null };
	body: { getReader(): { read(): Promise<{ done: boolean; value?: Uint8Array }>; cancel(): Promise<unknown> } } | null;
};

/** The body of `bodied`, read to at most `limit` bytes, or undefined where it holds more. */
export async function limitedBody(bodied: TBodied, limit: number): Promise<Uint8Array<ArrayBuffer> | undefined> {
	const stated = bodied.headers.get("content-length");
	if (stated !== null && Number(stated) > limit) return undefined;
	const reader = bodied.body?.getReader();
	if (reader === undefined) return new Uint8Array(new ArrayBuffer(0));
	const pieces: Uint8Array[] = [];
	let length = 0;
	for (;;) {
		const { done, value } = await reader.read();
		if (done || value === undefined) break;
		length += value.length;
		if (length > limit) {
			await reader.cancel();
			return undefined;
		}
		pieces.push(value);
	}
	const body = new Uint8Array(new ArrayBuffer(length));
	let at = 0;
	for (const piece of pieces) {
		body.set(piece, at);
		at += piece.length;
	}
	return body;
}
