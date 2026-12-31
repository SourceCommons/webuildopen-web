import { DomainError } from "../domain/errors";
import type { Services } from "../services.server";
import { parseChoice } from "../views/links-view";
import { attempt, checkRate } from "./forms";

/** The page and the inline editor use the same permissions and rate limit. */
export function changeRelation(services: Services, here: string, form: FormData) {
	return attempt(async () => {
		await checkRate(services, "link");
		if (form.get("intent") === "unlink") {
			const [verb = "", id = ""] = String(form.get("link") ?? "").split(":");
			return services.repository.removeLink(id, verb);
		}
		const choice = parseChoice(form.get("choice"));
		const other = form.get("other");
		if (form.get("intent") !== "link" || !choice || typeof other !== "string") throw new DomainError("error.choice");
		const [from, to] = choice.direction === "out" ? [here, other] : [other, here];
		await services.repository.addLink({ from, verb: choice.verb, to, origin: "declared" });
	});
}
