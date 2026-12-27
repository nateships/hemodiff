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
	name=$1
	shift
	HOME="$home" ../../build/hemodiff --screenshot "$PWD/../$name.png" "$@"
}

draw window old/transfusion.py new/transfusion.py
draw folders old new
draw merge -o bank.toml merge/ours/bank.toml merge/base/bank.toml merge/theirs/bank.toml

code="$home/code"
{
	printf '%s\n' "$code/clinic"
	printf '%s\t%s\n' "$code/bank/old.toml" "$code/bank/new.toml"
	printf '%s\t%s\n' "$home/reports/2025" "$home/reports/2026"
	printf '%s\t%s\t%s\t%s\n' "$home/bank.toml" /base/bank.toml /theirs/bank.toml "$code/bank/bank.toml"
} >"$own/recent"
draw start --start

printf 'look = light\n' >"$own/settings"
draw settings --settings old/transfusion.py new/transfusion.py

for name in window folders merge start settings; do
	cwebp -quiet -q 90 "../$name.png" -o "../public/$name.webp"
done
