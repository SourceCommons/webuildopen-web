import { languageName, formatDate, verbBefore } from "~/lib/i18n/messages";
import { fieldKey } from "~/lib/views/present";
import type { RevisionView } from "~/lib/views/revisions";
import { ExternalLink, ItemLink, Verified } from "./items";
import { Rich, useTexts } from "./shell";

function RevisionText({ revision }: { revision: RevisionView }) {
	const { lang, t } = useTexts();
	const { kind, author, item, other, verb, url } = revision;
	const places = {
		author: author.href ? <><a href={author.href}>{author.name}</a>{author.verified && <Verified />}</> : author.name,
		item: <ItemLink item={item} />,
	};
	if (revision.reason) return <Rich k={revision.reason === "reply" ? "news.reply" : "news.mention"} {...places} />;
	switch (kind) {
		case "created":
			// The page of a person is born with their account.
			return <Rich k={author.href === item.href ? "revision.joined" : "revision.created"} {...places} />;
		case "message_added":
			return <Rich k="revision.message_added" {...places} />;
		case "use_declared":
			return <Rich k="revision.use_declared" {...places} />;
		case "review_added":
			return <Rich k="revision.review_added" {...places} />;
		case "text_edited":
			return (
				<Rich k="revision.text_edited" {...places} lang={revision.lang ? languageName(lang, revision.lang) : ""} />
			);
		case "type_edited":
			return <Rich k="revision.type_edited" {...places} />;
		case "image_edited":
			return <Rich k="revision.image_edited" {...places} />;
		case "address_edited":
			return <Rich k="revision.address_edited" {...places} />;
		case "built":
			return <Rich k="revision.built" {...places} url={url ? <ExternalLink href={url} /> : ""} />;
		case "stage_changed":
			return revision.move === "closed"
				? <Rich k="revision.closed" {...places} outcome={revision.outcome ? t(`outcome.${revision.outcome}`) : ""} />
				: <Rich k={`revision.${revision.move === "request" || revision.move === "open" ? revision.move : "build"}`} {...places} />;
		case "linked":
		case "use_confirmed":
			if (verb === "verb.maintained_by.out" && other?.href === author.href) return <Rich k="revision.in_charge" {...places} />;
			return (
				<Rich
					k="revision.linked" {...places} verb={verb && other ? verbBefore(lang, verb, other.title) : ""}
					other={other ? <ItemLink item={other} /> : ""}
				/>
			);
	}
}

function RevisionChanges({ revision }: { revision: RevisionView }) {
	const { lang, t } = useTexts();
	return (
		<details className="more">
			<summary>{t("revision.see")}</summary>
			<table className="changes" lang={revision.lang ?? undefined}>
				<thead lang={lang}>
					<tr>
						<th scope="col">{t("revision.field")}</th>
						<th scope="col">{t("revision.before")}</th>
						<th scope="col">{t("revision.after")}</th>
					</tr>
				</thead>
				<tbody>
					{revision.changes.map(({ field, before, after }) => (
						<tr key={field}>
							<th scope="row" lang={lang}>
								{t(fieldKey(revision.item, field))}
							</th>
							<td>{before || "–"}</td>
							<td>{after || "–"}</td>
						</tr>
					))}
				</tbody>
			</table>
		</details>
	);
}

/** Who changed what and when, most recent first. Each day is written once. */
export function RevisionList({ revisions }: { revisions: RevisionView[] }) {
	const { lang } = useTexts();
	const days: { day: string; revisions: RevisionView[] }[] = [];
	for (const revision of revisions) {
		const day = revision.at.slice(0, 10);
		const last = days.at(-1);
		if (last?.day === day) last.revisions.push(revision);
		else days.push({ day, revisions: [revision] });
	}
	return (
		<ol className="days">
			{days.map(({ day, revisions: ofDay }) => (
				<li key={ofDay[0]?.id}>
					<time dateTime={day}>{formatDate(lang, day)}</time>
					<ol className="revisions">
						{ofDay.map((revision) => (
							<li key={revision.id}>
								<RevisionText revision={revision} />
								{!revision.reason && revision.changes.length > 0 && <RevisionChanges revision={revision} />}
							</li>
						))}
					</ol>
				</li>
			))}
		</ol>
	);
}
