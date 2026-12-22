/** A file or a body the page holds, as the data: URL a step takes it as. */

/** Returns the bytes of `file` as a data: URL of its media type. */
export function readAsDataUrl(file: Blob): Promise<string> {
	return new Promise((resolve, reject) => {
		const reader = new FileReader();
		reader.onload = () => resolve(String(reader.result));
		reader.onerror = () => reject(reader.error === null ? new Error(`the file ${file instanceof File ? file.name : "chosen"} couldn't be read`) : reader.error);
		reader.readAsDataURL(file);
	});
}
