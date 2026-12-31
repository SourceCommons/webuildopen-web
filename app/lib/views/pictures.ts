import { picturePath } from "../domain/drawings";
import { isPeople, type Item, type Profile } from "../domain/types";
import type { Repository } from "../repository/types";

/** The picture of each person in a list, by the id of their page. */
export async function peoplePictures(repository: Repository, items: Item[]): Promise<Record<string, string>> {
	const people = items.filter((item) => isPeople(item.type));
	const profiles = people.length > 0 ? await repository.profiles(people.map((item) => item.createdBy)) : new Map<string, Profile>();
	return Object.fromEntries(people.flatMap((item) => {
		const profile = profiles.get(item.createdBy);
		return profile?.itemId === item.id ? [[item.id, picturePath(profile)]] : [];
	}));
}
