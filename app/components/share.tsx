import { TextToCopy, useShell, useTexts, WebLink } from "./shell";

/** Some of these places read "+" as a plus sign. */
const query = (values: Record<string, string>) => new URLSearchParams(values).toString()
	// A path in a query can keep its slashes and colons. Lists repeat each shared address five times.
	.replaceAll("+", "%20").replaceAll("%2F", "/").replaceAll("%3A", ":");

/** Where to send a page: its address to copy, then the places people already use. */
export function Share({ path, text, badge, open }: {
	path: string;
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
		{ name: "X", href: `https://x.com/intent/post?${query({ text, url: address })}` },
		{ name: "LinkedIn", href: `https://www.linkedin.com/sharing/share-offsite/?${query({ url: address })}` },
		{ name: "Bluesky", href: `https://bsky.app/intent/compose?${query({ text: `${text} ${address}` })}` },
		{ name: "Reddit", href: `https://www.reddit.com/submit?${query({ url: address, title: text })}` },
		{ name: t("share.email"), href: `mailto:?${query({ subject: text, body: address })}` },
	];
	return (
		<details className="sharing" open={open}>
			<summary title={t("share.open")}><img src="/share.svg" width="20" height="20" alt={t("share.open")} /></summary>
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
