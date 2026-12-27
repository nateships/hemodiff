#!/bin/sh
# Draw the window pictures of the README and the site again. It needs cwebp.
set -eu

cd "$(dirname "$0")/../docs/demo"
home=$(mktemp -d)
trap 'rm -rf "$home"' EXIT
own="$home/Library/Application Support/hemodiff"
mkdir -p "$own"

# The home folder is empty, so the pictures do not show the settings of a person.
draw() {
	file=$1
	shift
	HOME="$home" ../../build/hemodiff --screenshot "$file" "$@"
}

code="$home/code"
{
	printf '%s\n' "$code/clinic"
	printf '%s\t%s\n' "$code/bank/old.toml" "$code/bank/new.toml"
	printf '%s\t%s\n' "$home/reports/2025" "$home/reports/2026"
	printf '%s\t%s\t%s\t%s\n' "$home/bank.toml" /base/bank.toml /theirs/bank.toml "$code/bank/bank.toml"
} >"$own/recent"

# Draw each window to the folder $1, with $2 at the end of the name.
windows() {
	draw "$1/window$2.png" old/transfusion.py new/transfusion.py
	draw "$1/folders$2.png" old new
	draw "$1/merge$2.png" -o bank.toml merge/ours/bank.toml merge/base/bank.toml merge/theirs/bank.toml
	draw "$1/images$2.png" images/before.png images/after.png
	draw "$1/table$2.png" --key donor donors/old.csv donors/new.csv
	draw "$1/start$2.png" --start
}

windows "$PWD/.." ""
printf 'look = light\n' >"$own/settings"
windows "$home" -light
draw "$home/settings.png" --settings old/transfusion.py new/transfusion.py
cwebp -quiet -q 90 "$home/settings.png" -o ../settings.webp

for name in window folders merge images table start; do
	cwebp -quiet -q 90 "../$name.png" -o "../public/$name.webp"
	cwebp -quiet -q 90 "$home/$name-light.png" -o "../public/$name-light.webp"
done

# Only the site shows the table.
rm ../table.png
