#!/usr/bin/env node
/**
 * Points git at the hooks this package holds, so a commit in the repository that installs it runs the pre-commit check and a pull
 * links any new workspace, and registers the merge driver that `.gitattributes` names for the actualities files, so a merge combines
 * two branches' files entry by entry. A checkout without git, such as an unpacked tarball, doesn't need hooks. A repository's
 * `prepare` script runs it: `haibun-install-hooks`, or, in a repository that links haibun's workspaces, `npm exec
 * --workspace=@haibun/tooling -- node bin/install-hooks.mjs`, so a missing workspace or an older haibun is named. The repository is
 * the one npm was run in.
 *
 * A linked worktree shares its repository's configuration with the main checkout, and each checkout holds its own hooks and driver,
 * so a linked worktree writes these settings to its own worktree configuration and leaves the main checkout's settings as they are.
 */
import { execFileSync } from "node:child_process";
import { existsSync, realpathSync } from "node:fs";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

/** The file whose merge driver the repository's `.gitattributes` names, and which core's rules require it to name. */
const ACTUALITIES_FILE = "actualities.json";
/** The values `git check-attr` states for an attribute that doesn't name a driver. */
const NOT_A_DRIVER = new Set(["unspecified", "unset", "set"]);

/** The variables a git hook sets for its own repository, which `post-merge` holds as it runs `npm install`. Each call names its
 *  repository by its directory, so it leaves them out, as core's `gitEnv` does. */
const HOOK_VARIABLES = ["GIT_DIR", "GIT_WORK_TREE", "GIT_INDEX_FILE", "GIT_PREFIX", "GIT_OBJECT_DIRECTORY", "GIT_COMMON_DIR"];
const env = Object.fromEntries(Object.entries(process.env).filter(([name]) => !HOOK_VARIABLES.includes(name)));
const git = (cwd, args) => execFileSync("git", args, { cwd, encoding: "utf8", stdio: "pipe", env }).trim();

/** Returns the arguments that scope `git config` to the checkout at `cwd`: its worktree configuration in a linked worktree, which it
 *  enables, and the repository's configuration in the main checkout. */
function checkoutScope(cwd) {
	const [gitDir, commonDir] = ["--git-dir", "--git-common-dir"].map((at) => resolve(cwd, git(cwd, ["rev-parse", at])));
	if (gitDir === commonDir) return [];
	git(cwd, ["config", "extensions.worktreeConfig", "true"]);
	return ["--worktree"];
}

/** Sets the hooks of the checkout at `cwd`, and the merge driver its `.gitattributes` names for the actualities file where `driver`
 *  exists. */
export function installHooks(cwd, hooks, driver) {
	const scope = checkoutScope(cwd);
	git(cwd, ["config", ...scope, "core.hooksPath", hooks]);
	const named = git(cwd, ["check-attr", "merge", "--", ACTUALITIES_FILE]).split(": merge: ")[1];
	if (named === undefined || NOT_A_DRIVER.has(named) || !existsSync(driver)) return;
	git(cwd, ["config", ...scope, `merge.${named}.name`, "the entries of two actualities files, by machine and conditions"]);
	git(cwd, ["config", ...scope, `merge.${named}.driver`, `node "${driver}" %O %A %B`]);
}

// npm links the command as a symbolic link, so the script compares its own path with the real path of the command that ran.
if (process.argv[1] !== undefined && realpathSync(process.argv[1]) === fileURLToPath(import.meta.url)) {
	const repository = process.env.INIT_CWD ?? process.cwd();
	try {
		git(repository, ["rev-parse", "--git-dir"]);
	} catch {
		console.info("haibun-install-hooks: this isn't a git checkout, so it leaves the hooks alone.");
		process.exit(0);
	}
	const hooks = fileURLToPath(new URL("../hooks", import.meta.url));
	// The cli package is this package's sibling in haibun's workspaces and in an installed node_modules/@haibun.
	const driver = fileURLToPath(new URL("../../cli/bin/haibun-merge-actualities.js", import.meta.url));
	installHooks(repository, hooks, driver);
	if (existsSync(join(repository, "haibun", ".git"))) installHooks(join(repository, "haibun"), hooks, driver);
}
