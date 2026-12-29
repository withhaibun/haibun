// Minimal type declarations for elkjs's bundled browser/worker entry (no Node web-worker import).
declare module "elkjs/lib/elk.bundled.js" {
	export type ElkPoint = { x: number; y: number };
	export type ElkEdgeSection = { id: string; startPoint: ElkPoint; endPoint: ElkPoint; bendPoints?: ElkPoint[] };
	export type ElkExtendedEdge = { id: string; sources: string[]; targets: string[]; sections?: ElkEdgeSection[] };
	export type ElkNode = {
		id: string;
		x?: number;
		y?: number;
		width?: number;
		height?: number;
		layoutOptions?: Record<string, string>;
		children?: ElkNode[];
		edges?: ElkExtendedEdge[];
	};
	export default class ELK {
		layout(graph: ElkNode): Promise<ElkNode>;
	}
}
