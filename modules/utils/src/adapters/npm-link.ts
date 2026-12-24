import { execFileSync } from "child_process";
import fs from "fs";
import { shellEnvironment } from "@haibun/core/lib/actuality/domains/held-module-options.js";

/** Links each dependency and development dependency that the package.json in the working directory lists, and returns npm's output for each. */
export function linkDependencies(): string[] {
	const pkg = JSON.parse(fs.readFileSync("./package.json", "utf-8"));
	const listed: (Record<string, string> | undefined)[] = [pkg.dependencies, pkg.devDependencies];
	return listed
		.flatMap((dependencies) => (dependencies === undefined ? [] : Object.keys(dependencies)))
		.map((name) => {
			console.log(`Linking ${name}`);
			// npm receives the name as one argument, without a shell, so a name with a metacharacter doesn't change the command.
			return execFileSync("npm", ["link", name], { env: shellEnvironment() }).toString();
		});
}
