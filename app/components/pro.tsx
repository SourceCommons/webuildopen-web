import { pagePath } from "~/lib/i18n/paths";
import { proPrices } from "~/lib/views/ratings";
import { CsrfField, useTexts } from "./shell";

/** What Pro adds, its price, and the one gesture that exists today: joining the waiting list. */
export function ProOffer({ kind, joined }: {
	/** Left out on the page of the offer, whose title already says it. */
	kind?: "prompts" | "projects"; joined: boolean }) {
	const { lang, t } = useTexts();
	const [first, ...others] = proPrices(lang);
	return (
		<section className="pro-offer" id="pro" aria-label="Pro">
			<div>
				{kind && <><p className="pro-mark">Pro</p><h2>{t(`rate.${kind}.pro`)}</h2></>}
				<p>{t(`pro.text.${kind ?? "projects"}`)}</p>
			</div>
			<div>
				<p className="pro-price"><b>{first}</b> {t("pro.month")}</p>
				<p className="meta">{others.join(" · ")}</p>
				{joined ? (
					<p className="pro-joined"><strong>{t("pro.joined")}</strong><br /><span className="meta">{t("pro.notice")}</span></p>
				) : (
					<form method="post" action={pagePath("pro")}>
						<CsrfField />
						<button name="intent" value="join">{t("pro.join")}</button>
						<p className="meta">{t("pro.free")}</p>
					</form>
				)}
			</div>
		</section>
	);
}
