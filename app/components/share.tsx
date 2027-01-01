import { TextToCopy, useShell, useTexts, WebLink } from "./shell";

/** Some of these places read "+" as a plus sign. */
const query = (values: Record<string, string>) => new URLSearchParams(values).toString().replaceAll("+", "%20");

// Each list entry repeats its address five times. Web queries can keep
// slashes and colons, while mailto keeps the original percent encoding.
const webQuery = (values: Record<string, string>) => query(values).replaceAll("%2F", "/").replaceAll("%3A", ":");

/** Where to send a page: its address to copy, then the places people already use. */
export function Share({ path, text, badge, open, request }: {
	path: string;
	/** The colour of the request it points to. */
	request?: string;
	/** What the message says before the address. */
	text: string;
	/** For the people who look after the page: a picture for the README of their repository. */
	badge?: { image: string; title: string };
	/** Right after a page is published, when its author wants to make it known. */
	open?: boolean;
}) {
	const { t } = useTexts();
	const origin = useShell()?.origin ?? "";
	const address = origin + path;
	const places = [
		{ name: "X", href: `https://x.com/intent/post?${webQuery({ text, url: address })}` },
		{ name: "LinkedIn", href: `https://www.linkedin.com/sharing/share-offsite/?${webQuery({ url: address })}` },
		{ name: "Bluesky", href: `https://bsky.app/intent/compose?${webQuery({ text: `${text} ${address}` })}` },
		{ name: "Reddit", href: `https://www.reddit.com/submit?${webQuery({ url: address, title: text })}` },
		{ name: t("share.email"), href: `mailto:?${query({ subject: text, body: address })}` },
	];
	return (
		<details className="sharing" open={open}>
			<summary className={request} title={t("share.open")}>
				<span className="share-icon" role="img" aria-label={t("share.open")} />
			</summary>
			<div className="share-options">
				<TextToCopy label={t("share.address")} button={t("share.copy")} done={t("share.copied")} event="address-copied">{address}</TextToCopy>
				<div className="places">
					{places.map(({ name, href }) => <WebLink key={name} href={href} trusted>{name}</WebLink>)}
				</div>
				{badge && (
					<details className="readme">
						<summary>{t("share.badge_open")}</summary>
						<p><img src={badge.image} alt="" height="20" /></p>
						<TextToCopy label={t("share.badge")} button={t("share.badge_copy")} done={t("share.badge_copied")} event="badge-copied">
							{`[![${badge.title.replace(/[[\]\\]/g, "\\$&")}](${origin}${badge.image})](${address})`}
						</TextToCopy>
					</details>
				)}
			</div>
		</details>
	);
}
