import { expect, it } from "vitest";
import { tagDetails, TOPICS } from "../../app/lib/domain/tags";
import { newItem, openDatabase } from "./database";

it("keeps at most five distinct topics per work, independent of communities", async () => {
	const base = await openDatabase();
	const owner = (await base.signUp("River")).id;
	const other = (await base.signUp("Sky")).id;
	const tags = TOPICS.slice(0, 5).map(topic => topic.id);
	const publish = (more: Record<string, unknown>) => base.as<{ id: string }>(owner, "select publish($1) as id",
		[{ item: newItem("Atlas", more), maintain: true }]);
	const [{ id } = { id: "" }] = await publish({ tags, tagDetails: tagDetails(tags) });
	const read = () => base.as(null, "select communities,tags from item_cards where id=$1", [id]);
	expect(await read()).toEqual([{ communities: [], tags }]);
	const save = (user: string | null, ids: string[]) => base.as(user, "select set_tags($1,$2,$3)", [id, ids, JSON.stringify(tagDetails(ids))]);
	await expect(save(null, [])).rejects.toThrow(/permission denied/);
	await expect(save(other, [])).rejects.toThrow("error.edit.not_yours");
	for (const ids of [["Q999999999"], ["Q47307", "Q47307"], [...tags, "Q47307"]]) {
		await expect(save(owner, ids)).rejects.toThrow(/check constraint/);
	}
	await expect(publish({ isMissing: true, type: "code", tags })).rejects.toThrow(/check constraint/);
	for (const topic of TOPICS) await save(owner, [topic.id]);
	await save(owner, ["k:océan", "Q4006", "k:地図"]);
	expect(await read()).toEqual([{ communities: [], tags: ["k:océan", "Q4006", "k:地図"] }]);
	for (const name of ["test,test", "x".repeat(21), ""]) {
		await expect(base.as(owner, "select set_tags($1,$2,$3)", [id, ["k:" + name],
			JSON.stringify([{ id: "k:" + name, name, fr: name }])])).rejects.toThrow(/check constraint/);
	}
	await save(owner, []);
	expect(await read()).toEqual([{ communities: [], tags: [] }]);
	await base.db.close();
}, 60_000);
