#!/usr/bin/env python3
"""Build the bundled vehicle data the app uses when FuelEconomy.gov is down.

Usage:
  1. Download and unzip https://www.fueleconomy.gov/feg/epadata/vehicles.csv.zip
  2. python3 scripts/build-vehicle-data.py path/to/vehicles.csv

Writes public/vehicles/years.json plus one <year>.json per model year, shaped
  { make: { model: [{ id, text, ...the EPA fields getVehicleMPG reads }] } }
"""
import csv
import json
import sys
from collections import Counter, defaultdict
from pathlib import Path

OUT = Path(__file__).resolve().parent.parent / 'public' / 'vehicles'
NUMERIC = ['city08', 'highway08', 'comb08', 'cityE', 'highwayE', 'combE', 'range']


def label(row):
    """Trim label in the style of the API's options menu."""
    parts = [row['trany'].replace('Automatic', 'Auto').replace('Manual', 'Man')]
    if row['cylinders']:
        parts.append(f"{row['cylinders']} cyl")
    if row['displ'] and float(row['displ']) > 0:
        parts.append(f"{row['displ']} L")
    if row['tCharger']:
        parts.append('Turbo')
    if row['sCharger']:
        parts.append('Supercharger')
    if row['atvType'] == 'EV' and row['evMotor']:
        parts.append(row['evMotor'])
    return ', '.join(p for p in parts if p) or 'Standard'


def disambiguate(trims):
    """Give trims that share a label something the user can tell apart."""
    for key in ('drive', 'fuelType', 'eng_dscr'):
        counts = Counter(t['text'] for t, _ in trims)
        for trim, row in trims:
            if counts[trim['text']] > 1 and row[key]:
                trim['text'] += f", {row[key]}"
    counts = Counter(t['text'] for t, _ in trims)
    seen = Counter()
    for trim, _ in trims:
        text = trim['text']
        if counts[text] > 1:
            seen[text] += 1
            trim['text'] = f"{text} (version {seen[text]})"


def main(path):
    years = defaultdict(lambda: defaultdict(lambda: defaultdict(list)))
    with open(path, newline='', encoding='utf-8') as f:
        for row in csv.DictReader(f):
            row = {k: '' if v == 'NA' else v for k, v in row.items()}
            trim = {'id': row['id'], 'text': label(row), 'VClass': row['VClass']}
            if row['atvType']:
                trim['atvType'] = row['atvType']
            for key in NUMERIC:
                value = float(row[key] or 0)
                if value > 0:
                    trim[key] = int(value) if value.is_integer() else round(value, 2)
            years[row['year']][row['make']][row['model']].append((trim, row))

    OUT.mkdir(parents=True, exist_ok=True)
    for old in OUT.glob('*.json'):
        old.unlink()
    for year, makes in years.items():
        data = {}
        for make, models in sorted(makes.items()):
            data[make] = {}
            for model, trims in sorted(models.items()):
                disambiguate(trims)
                data[make][model] = [t for t, _ in trims]
        (OUT / f'{year}.json').write_text(json.dumps(data, separators=(',', ':')))
    (OUT / 'years.json').write_text(json.dumps(sorted(years, reverse=True)))
    print(f'Wrote {len(years)} model years to {OUT}')


if __name__ == '__main__':
    if len(sys.argv) != 2:
        sys.exit(__doc__)
    main(sys.argv[1])
