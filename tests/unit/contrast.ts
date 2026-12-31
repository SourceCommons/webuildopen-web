function luminance(hex: string): number {
	const full = hex.length === 4 ? hex.replace(/\w/g, "$&$&") : hex;
	const [r = 0, g = 0, b = 0] = [1, 3, 5]
		.map((start) => Number.parseInt(full.slice(start, start + 2), 16) / 255)
		.map((value) => (value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4));
	return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

/** How far apart two colours are, as WCAG counts it: from 1 to 21. */
export function contrast(one: string, two: string): number {
	const values = [luminance(one), luminance(two)];
	return (Math.max(...values) + 0.05) / (Math.min(...values) + 0.05);
}
