/**
 * What a plan of rows forecasts for its own finish: the work its unfinished rows estimate, weighed by how the work its finished rows
 * measured fell to what they estimated, and shared among the workers that hold a claimed row. One reading of one shape, so a script that
 * prints the plan and the page that draws its chart state the same figures from the same records.
 */
import { effortText } from "../../actuality/domains/record-time.js";
import { SCHEMA_ACTIVE_ACTION_STATUS, SCHEMA_COMPLETED_ACTION_STATUS } from "../../domains/vocabularies.js";

/** The work a plan's record states for itself and the times it counts: the status its row wrote, the work it estimates in ms, the worker
 *  its row names as its own, and the times its record counts its work starting and ending. A record that states no status is no row of the
 *  plan, a row that states no estimate holds no work of its own, so a lane and a row that only starts another add nothing and the work
 *  within them is counted once, and a row that names no worker is claimed by none. */
export type TPlanRecord = { status?: string; effortMs: number; agent?: string | null; startedMs?: number; endedMs?: number };

/** What a plan's forecast holds: the work its unfinished rows estimate, the share its finished rows measured to what they estimated,
 *  the workers that share the work, and the time the work finishes at. */
export type TPlanForecast = { effortMs: number; ratio: number; lanes: number; finishMs: number };

/** Whether `status` names the term `term`: a record holds its status by the term's compact IRI, `schema:CompletedActionStatus`, while a
 *  read that took the full IRI ends with the same name. */
const namesTerm = (status: string, term: string): boolean => status.endsWith(term);

/** The time a record counts between starting and ending its work, and none where it states only one of the two. */
const measuredMs = (record: TPlanRecord): number =>
	record.startedMs !== undefined && record.endedMs !== undefined && record.endedMs > record.startedMs ? record.endedMs - record.startedMs : 0;

/** Whether the row names the worker that holds its claim, which is what makes an in-progress mark one worker's lane: a section heading or
 *  an old schedule row whose line states no `Agent:` names no worker and works no part of the plan. */
const holdsClaim = (record: TPlanRecord): boolean => record.agent !== undefined && record.agent !== null;

/** The records each figure of a plan's forecast is read from: the unfinished records that estimate work, the unfinished ones a worker
 *  holds a claim on, and the finished ones that state both an estimate and a measured time, whose share weighs the estimates. A record is
 *  at work when it names its worker and either its status names the work active or it counts a start and no end. */
export function forecastRecordsOf<T extends TPlanRecord>(records: Iterable<T>): { open: T[]; atWork: T[]; weighed: T[] } {
	const rows = [...records].filter((record): record is T & { status: string } => record.status !== undefined);
	const completed = (record: { status: string }): boolean => namesTerm(record.status, SCHEMA_COMPLETED_ACTION_STATUS);
	const unfinished = rows.filter((record) => !completed(record));
	return {
		open: unfinished.filter((record) => record.effortMs > 0),
		atWork: unfinished.filter(
			(record) => holdsClaim(record) && (namesTerm(record.status, SCHEMA_ACTIVE_ACTION_STATUS) || (record.startedMs !== undefined && record.endedMs === undefined)),
		),
		weighed: rows.filter((record) => completed(record) && measuredMs(record) > 0 && record.effortMs > 0),
	};
}

/** Returns the forecast of the plan whose records are `records`, read at `now`, the time its unfinished work starts being worked on.
 *  Its work is what its unfinished records estimate, weighed by the share its finished ones that state an estimate and a measured time
 *  ran to, which is 1 where none of them states both, so a plan whose finished rows state no measure forecasts its estimates. That work is
 *  shared among the workers that hold a claimed row, counted once each however many rows one holds, which is one worker where the plan
 *  names none, so a plan whose marks name no worker forecasts its whole work in one lane rather than none. */
export function planForecastOf(records: Iterable<TPlanRecord>, now: number): TPlanForecast {
	const { open, atWork, weighed } = forecastRecordsOf(records);
	const effortMs = open.reduce((work, record) => work + record.effortMs, 0);
	const estimated = weighed.reduce((work, record) => work + record.effortMs, 0);
	const ratio = estimated === 0 ? 1 : weighed.reduce((work, record) => work + measuredMs(record), 0) / estimated;
	const lanes = Math.max(1, new Set(atWork.map((record) => record.agent)).size);
	return { effortMs, ratio, lanes, finishMs: now + Math.round((effortMs * ratio) / lanes) };
}

/** A figure a forecast read, in words, named by the records of `forecastRecordsOf` it is read from. */
export type TForecastPart = { of: keyof ReturnType<typeof forecastRecordsOf>; text: string };

/** Returns the figures a forecast read, in the words a plan states them in: the work its unfinished rows estimate, how many rows its
 *  claimed workers work at once, and, where the finished rows took more or less time than they estimated, the share the forecast adds or
 *  takes off. */
export const forecastParts = ({ effortMs, ratio, lanes }: TPlanForecast): TForecastPart[] => {
	const atOnce = lanes === 1 ? "one row" : `${lanes} rows`;
	const percent = Math.round((ratio - 1) * 100);
	const past = percent === 0 ? [] : [{ of: "weighed" as const, text: percent > 0 ? `plus ${percent}% for past overruns` : `less ${-percent}% as past work ran early` }];
	return [{ of: "open", text: `${effortText(effortMs)} of open work` }, { of: "atWork", text: `${atOnce} at a time` }, ...past];
};

/** Returns the figures of `forecastParts` as one text. */
export const forecastText = (forecast: TPlanForecast): string =>
	forecastParts(forecast)
		.map(({ text }) => text)
		.join(", ");

/** Returns the day the work finishes, dated on the UTC calendar, which is the day unit a plan's calendar reads in. */
export const finishDay = (finishMs: number): string => new Date(finishMs).toISOString().slice(0, 10);
