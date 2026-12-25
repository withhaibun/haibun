/** Names that no other page makes: a draft's id, an update's and a session's. */
import { base64url } from "@haibun/core/lib/domains/base64.js";

const NAME_OCTETS = 16;

/** Returns a new name of random octets, in base64url. */
export const newName = (): string => base64url(crypto.getRandomValues(new Uint8Array(NAME_OCTETS)));
