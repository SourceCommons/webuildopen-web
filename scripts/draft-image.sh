#!/bin/sh
# Write just the base64 WebP to stdout. Inspect the original and the result.
set -eu
input=${1:?Pass the local PNG, JPEG or WebP file}
test -f "$input" && test "$(wc -c < "$input")" -le 16000000 || exit 1
case $(od -An -N4 -tx1 < "$input" | tr -d ' \n') in
	89504e47) format=png ;;
	ffd8ff*) format=jpeg ;;
	52494646) format=webp ;;
	*) echo "Expected a PNG, JPEG or WebP." >&2; exit 1 ;;
esac

for pair in 1600:85 1440:80 1280:76 960:73 800:70; do
	encoded=$(magick -limit width 10000 -limit height 10000 -limit memory 128MiB -limit disk 256MiB \
		"$format:-[0]" -auto-orient -resize "${pair%:*}x${pair%:*}>" -strip -quality "${pair#*:}" webp:- < "$input" | base64 | tr -d '\n')
	if test -n "$encoded" && test "${#encoded}" -lt 400000; then
		printf '%s' "$encoded"
		exit 0
	fi
done
echo "No suitable image under 300 kB." >&2
exit 1
