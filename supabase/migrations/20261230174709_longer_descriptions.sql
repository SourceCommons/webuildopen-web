-- Descriptions and the intended use of a request share this field.
alter table public.item_texts
	drop constraint item_texts_summary_check,
	add constraint item_texts_summary_check check (char_length(summary) <= 320);
