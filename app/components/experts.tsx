import { choices, rowNames, type ExpertPage, type Opinion } from "~/lib/domain/experts";
import { parseHttpsUrl } from "~/lib/domain/urls";
import { CsrfField, useTexts, WebLink } from "./shell";

export function Signature({ opinion }: { opinion: Opinion }) {
	const { t } = useTexts();
	const proof = parseHttpsUrl(opinion.proof);
	return <span className="expert-signature">
		{opinion.photo && <img width="48" height="48" src={`/images/experts/${opinion.id}`} alt="" />}
		<span>
			<strong>{proof ? <WebLink href={proof}>{opinion.name}</WebLink> : opinion.name}</strong>
			{opinion.organization && <span> · {opinion.organization}</span>}
			{opinion.verified && proof && <span className="meta"> · {t("expert.social")}</span>}
		</span>
	</span>;
}

export function Responses({ opinion, preview }: { opinion: Opinion; preview?: boolean }) {
	const { t } = useTexts();
	return <dl className="expert-answers">
		{opinion.questions.map(q => {
			const values = opinion.answers[q.id];
			if (!values?.length || (preview && !q.card)) return null;
			const rows = rowNames(q);
			const order = rows.map((name, i) => ({ name, value: values[i] ?? "" }));
			if (q.type === "rank") order.sort((a,b) => Number(a.value) - Number(b.value));
			return <div key={q.id}>
				<dt className={preview && !q.label ? "visually-hidden" : undefined}>{q.label || t("expert.default")}</dt>
				<dd>{rows.length ? order.map(({ name, value }) => <div className="expert-result" key={name}>
					<span>{name}</span>
					<b>{q.type === "stars" ? "★".repeat(Number(value)) : value}</b>
				</div>) : q.type === "scale" ? <>{values[0]} / 10 · {q.options[0]} → {q.options[1]}</> : values.join(", ")}</dd>
			</div>;
		})}
	</dl>;
}

export function ExpertSection({ here, data, manage, closed }: {
	here: string; data: ExpertPage; manage: boolean; closed: boolean;
}) {
	const { t } = useTexts();
	const path = here + "/experts/";
	return <section className="expert-section" aria-labelledby="experts">
		<div className="section-head">
			<h2 id="experts">{t("expert.title")}</h2>
			<div className="expert-links">
				{!closed && <a href={path + "write"}>{t("expert.write")}</a>}
				{data.settings.publish && <a href={path + "results"}>{t("expert.results")}</a>}
				{manage && <a href={path + "review"}>{t("tabs.manage")}</a>}
			</div>
		</div>
		{data.settings.criteria && <p className="expert-lines">{data.settings.criteria}</p>}
		{data.opinions.map(opinion => <article className="opinion" key={opinion.id}>
			<Signature opinion={opinion} />
			<Responses opinion={opinion} preview />
			<a href={path + opinion.id}>{t("expert.full")}<span className="visually-hidden"> · {opinion.name}</span></a>
		</article>)}
	</section>;
}

export function ReviewQueue({ opinions }: { opinions: Opinion[] }) {
	const { t } = useTexts();
	const pending = opinions.filter(o => o.state === "pending");
	const published = opinions.filter(o => o.state === "published");
	return <>
		{!pending.length && <p className="empty">{t("expert.empty")}</p>}
		{pending.map(o => <article className="opinion" key={o.id}>
			<Signature opinion={o} />
			{o.email && <p className="meta">{t("expert.verified")} · <a href={"mailto:" + encodeURIComponent(o.email)}>{o.email}</a></p>}
			<Responses opinion={o} />
			<form method="post" className="stack">
				<CsrfField />
				<input type="hidden" name="entry" value={o.id} />
				{o.organization && <label className="choice"><input name="affiliation" type="checkbox" required />{t("expert.affiliation")}</label>}
				<div className="row">
					<button name="action" value="published">{t("expert.publish")}</button>
					<button name="action" className="as-link" formNoValidate value="rejected">{t("expert.decline")}</button>
				</div>
			</form>
		</article>)}
		{published.length > 0 && <details className="fill-in">
			<summary>{t("expert.reviews")} ({published.length})</summary>
			{published.map(o => <article className="opinion" key={o.id}>
				<Signature opinion={o} />
				<Responses opinion={o} />
				<form method="post">
					<CsrfField />
					<input type="hidden" name="entry" value={o.id} />
					<button name="action" className="as-link" value="rejected">{t("expert.unpublish")}</button>
				</form>
			</article>)}
		</details>}
	</>;
}

export function Statistics({ data, manage }: { data: ExpertPage; manage?: boolean }) {
	const { t } = useTexts();
	return <>
		{manage && <form method="post" className="row expert-publish">
			<CsrfField />
			<input name="version" type="hidden" value={data.settings.version} />
			<label className="choice"><input type="checkbox" name="publish" defaultChecked={data.settings.publish} />{t("expert.publish_stats")}</label>
			<button>{t("edit.button")}</button>
		</form>}
		{!data.totals.length && <p className="empty">{t("expert.no_stats")}</p>}
		{data.settings.questions.map(q => {
			const bins = data.totals.filter(total => total.id === q.id);
			if (!bins.length) return null;
			const rows = rowNames(q);
			return <section key={q.id} className="expert-chart">
				<h2>{q.label || t("expert.default")}</h2>
				{q.type === "scale" && <p className="meta">{q.options[0]} → {q.options[1]}</p>}
				{q.type === "rank" && <p className="meta">{t("expert.rank")}</p>}
				{(rows.length ? rows : [""]).map((row,index) => {
					const counts = bins.filter(bin => bin.row === index);
					const total = counts.reduce((sum, bin) => sum + bin.count, 0);
					return <div key={row}>
						{row && <h3>{row}</h3>}
						{choices(q).map(value => {
							const count = counts.find(bin => bin.value === value)?.count ?? 0;
							return <div className="expert-bin" key={value}>
								<span>{q.type === "stars" ? value + " ★" : value}</span>
								<meter aria-label={value} value={count} min={0} max={Math.max(1,total)} />
								<b>{count}</b>
							</div>;
						})}
					</div>;
				})}
			</section>;
		})}
	</>;
}
