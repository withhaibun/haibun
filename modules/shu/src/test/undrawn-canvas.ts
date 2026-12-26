import { vi } from "vitest";

const noDraw = (): undefined => undefined;

/** Gives a test without a browser a `document` whose canvas takes what is painted on it and draws nothing. */
export const stubUndrawnCanvas = (): void => {
	const context = {
		beginPath: noDraw,
		rect: noDraw,
		moveTo: noDraw,
		lineTo: noDraw,
		closePath: noDraw,
		fill: noDraw,
		fillRect: noDraw,
		createRadialGradient: () => ({ addColorStop: noDraw }),
	};
	vi.stubGlobal("document", { createElement: () => ({ width: 0, height: 0, getContext: () => context }) });
};

/** The texture of a canvas that draws nothing. */
export class UndrawnTexture {
	clone(): UndrawnTexture {
		return new UndrawnTexture();
	}
}
