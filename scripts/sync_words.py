#!/usr/bin/env python3
"""
Synchronizes words.md into preschool-games/words.json and words.json at root.
Includes all categories with bilingual German and English data, grammatical articles,
emojis, parts of speech, and child-friendly definitions.
"""

import json
import os
import re

SCRIPT_DIR = os.path.dirname(os.path.abspath(__file__))
ROOT_DIR = os.path.abspath(os.path.join(SCRIPT_DIR, '..'))

CATEGORIES = [
    {"id": "school", "emoji": "🏫", "nameDe": "Schule & Kindergarten", "nameEn": "School & Kindergarten"},
    {"id": "vacation", "emoji": "🏖️", "nameDe": "Urlaub & Reisen", "nameEn": "Vacation & Travel"},
    {"id": "vehicles", "emoji": "🚗", "nameDe": "Fahrzeuge & Autos", "nameEn": "Vehicles & Cars"},
    {"id": "car_parts", "emoji": "🛞", "nameDe": "Autoteile", "nameEn": "Car Parts"},
    {"id": "traffic", "emoji": "🚦", "nameDe": "Straße & Verkehr", "nameEn": "Road & Traffic"},
    {"id": "living_room", "emoji": "🛋️", "nameDe": "Wohnzimmer & Flur", "nameEn": "Living Room & Hall"},
    {"id": "kitchen", "emoji": "🍳", "nameDe": "Küche & Esszimmer", "nameEn": "Kitchen & Dining"},
    {"id": "bedroom", "emoji": "🛏️", "nameDe": "Schlaf- & Kinderzimmer", "nameEn": "Bedroom & Nursery"},
    {"id": "bathroom", "emoji": "🛁", "nameDe": "Badezimmer", "nameEn": "Bathroom"},
    {"id": "cleaning", "emoji": "🧺", "nameDe": "Putzkammer & Haushalt", "nameEn": "Cleaning & Chores"},
    {"id": "garden", "emoji": "🪴", "nameDe": "Garten & Werkstatt", "nameEn": "Garden & Workshop"}
]

# Existing School & Vacation vocab
SCHOOL_WORDS = [
    {
        "id": "schule",
        "emoji": "🏫",
        "nameDe": "Die Schule",
        "nameEn": "The School",
        "posDe": "Substantiv",
        "posEn": "noun",
        "descDe": "Ein großes Gebäude mit Klassenzimmern, in dem Kinder lernen, malen und mit Freunden spielen.",
        "descEn": "A big building with classrooms where children go to learn, paint, and play with friends."
    },
    {
        "id": "rucksack",
        "emoji": "🎒",
        "nameDe": "Der Rucksack",
        "nameEn": "The Backpack",
        "posDe": "Substantiv",
        "posEn": "noun",
        "descDe": "Eine Tasche mit Reißverschluss auf dem Rücken für Brotzeit, Hefte und Schulsachen.",
        "descEn": "A zippered bag worn on your back to carry snacks, folders, and school supplies."
    },
    {
        "id": "lehrerin",
        "emoji": "👩‍🏫",
        "nameDe": "Die Lehrerin",
        "nameEn": "The Teacher",
        "posDe": "Substantiv",
        "posEn": "noun",
        "descDe": "Eine liebe Person in der Schule, die Aufgaben erklärt, Geschichten vorliest und hilft.",
        "descEn": "A caring person at school who explains activities, reads stories, and helps everyone learn."
    },
    {
        "id": "klassenzimmer",
        "emoji": "🪑",
        "nameDe": "Das Klassenzimmer",
        "nameEn": "The Classroom",
        "posDe": "Substantiv",
        "posEn": "noun",
        "descDe": "Der helle Raum in der Schule voller Tische, Spielecken und Bücher.",
        "descEn": "The bright room in the school filled with tables, play corners, and books."
    },
    {
        "id": "bleistift",
        "emoji": "✏️",
        "nameDe": "Der Bleistift",
        "nameEn": "The Pencil",
        "posDe": "Substantiv",
        "posEn": "noun",
        "descDe": "Ein Schreibstift aus Holz zum Zeichnen von Bildern und Nachspuren von Buchstaben.",
        "descEn": "A wooden writing stick used to draw pictures and trace letters."
    },
    {
        "id": "wachsmalstifte",
        "emoji": "🖍️",
        "nameDe": "Die Wachsmalstifte",
        "nameEn": "The Crayons",
        "posDe": "Substantiv",
        "posEn": "noun",
        "descDe": "Bunte Wachsstifte zum Ausmalen von Bildern und Gestalten von Kunstwerken.",
        "descEn": "A colorful wax stick used for coloring drawings and making artwork."
    },
    {
        "id": "schere",
        "emoji": "✂️",
        "nameDe": "Die Schere",
        "nameEn": "The Scissors",
        "posDe": "Substantiv",
        "posEn": "noun",
        "descDe": "Ein kindersicheres Schneidewerkzeug mit Griffen für die Finger zum Papierschneiden.",
        "descEn": "A child-safe cutting tool with loops for your fingers used to cut paper."
    },
    {
        "id": "brotdose",
        "emoji": "🥪",
        "nameDe": "Die Brotdose",
        "nameEn": "The Lunchbox",
        "posDe": "Substantiv",
        "posEn": "noun",
        "descDe": "Eine Dose mit Deckel, die dein Butterbrot, Obst und Snacks frisch hält.",
        "descEn": "A lidded container that keeps your sandwich, fruit, and snacks fresh for lunchtime."
    },
    {
        "id": "spielplatz",
        "emoji": "🛝",
        "nameDe": "Der Spielplatz",
        "nameEn": "The Playground",
        "posDe": "Substantiv",
        "posEn": "noun",
        "descDe": "Ein Bereich im Freien mit Schaukeln, Klettergerüsten und Rutschen.",
        "descEn": "An outdoor recess area with swings, climbing bars, and slides."
    },
    {
        "id": "schulglocke",
        "emoji": "🔔",
        "nameDe": "Die Schulglocke",
        "nameEn": "The School Bell",
        "posDe": "Substantiv",
        "posEn": "noun",
        "descDe": "Ein klingelnder Ton, der anzeigt, wann die Schule anfängt oder die Pause beginnt.",
        "descEn": "A ringing chime that signals when school starts, recess begins, or the day is done."
    },
    {
        "id": "schulbus",
        "emoji": "🚌",
        "nameDe": "Der Schulbus",
        "nameEn": "The School Bus",
        "posDe": "Substantiv",
        "posEn": "noun",
        "descDe": "Ein großer Bus, der Kinder abholt und sie sicher zur Schule bringt.",
        "descEn": "A large bus that picks children up and drives them safely to school."
    }
]

VACATION_WORDS = [
    {
        "id": "koffer",
        "emoji": "🧳",
        "nameDe": "Der Koffer",
        "nameEn": "The Suitcase",
        "posDe": "Substantiv",
        "posEn": "noun",
        "descDe": "Ein stabiler Koffer mit Rollen und Griff, gepackt mit Kleidung und Schuhen.",
        "descEn": "A sturdy box with wheels and a handle packed with clothes and shoes for a trip."
    },
    {
        "id": "flugzeug",
        "emoji": "✈️",
        "nameDe": "Das Flugzeug",
        "nameEn": "The Airplane",
        "posDe": "Substantiv",
        "posEn": "noun",
        "descDe": "Ein riesiges Flugzeug, das Menschen hoch über den Wolken in weite Ferien bringt.",
        "descEn": "A giant flying vehicle that carries people high above the clouds on faraway holidays."
    },
    {
        "id": "strand",
        "emoji": "🏖️",
        "nameDe": "Der Strand",
        "nameEn": "The Beach",
        "posDe": "Substantiv",
        "posEn": "noun",
        "descDe": "Ein sonniger Sandstrand direkt an den Meereswellen.",
        "descEn": "A sunny sandy shore right next to the ocean waves."
    },
    {
        "id": "meer",
        "emoji": "🌊",
        "nameDe": "Das Meer",
        "nameEn": "The Ocean",
        "posDe": "Substantiv",
        "posEn": "noun",
        "descDe": "Das weite Salzwasser, in dem Fische schwimmen und Menschen sich abkühlen.",
        "descEn": "The vast body of salty water where fish swim and people splash to cool off."
    },
    {
        "id": "sonnenschirm",
        "emoji": "⛱️",
        "nameDe": "Der Sonnenschirm",
        "nameEn": "The Parasol",
        "posDe": "Substantiv",
        "posEn": "noun",
        "descDe": "Ein großer bunter Schirm im Sand, der herrlich kühlen Schatten spendet.",
        "descEn": "A large colorful umbrella pushed into the sand to make cool shade."
    },
    {
        "id": "sandeimer",
        "emoji": "🪣",
        "nameDe": "Der Sandeimer",
        "nameEn": "The Sand Bucket",
        "posDe": "Substantiv",
        "posEn": "noun",
        "descDe": "Ein Eimer aus Kunststoff, um Sand und Meerwasser für Sandburgen zu holen.",
        "descEn": "A plastic pail used to scoop sand and carry sea water for building sandcastles."
    },
    {
        "id": "hotel",
        "emoji": "🏨",
        "nameDe": "Das Hotel",
        "nameEn": "The Hotel",
        "posDe": "Substantiv",
        "posEn": "noun",
        "descDe": "Ein großes Gebäude mit gemütlichen Zimmern und Betten für den Urlaub.",
        "descEn": "A big building with cozy rooms and beds where families stay while on holiday."
    },
    {
        "id": "zelt",
        "emoji": "🏕️",
        "nameDe": "Das Zelt",
        "nameEn": "The Tent",
        "posDe": "Substantiv",
        "posEn": "noun",
        "descDe": "Eine Unterkunft aus Stoff mit Zeltstangen zum Schlafen unter dem Sternenhimmel.",
        "descEn": "A fabric shelter set up outside with poles and stakes for sleeping under the stars."
    },
    {
        "id": "campingplatz",
        "emoji": "🌲",
        "nameDe": "Der Campingplatz",
        "nameEn": "The Campsite",
        "posDe": "Substantiv",
        "posEn": "noun",
        "descDe": "Ein grüner Wiesenplatz im Wald oder am See zum Zelten und Grillen.",
        "descEn": "A grassy meadow area in nature where you can pitch tents, roast marshmallows, and camp."
    },
    {
        "id": "berg",
        "emoji": "⛰️",
        "nameDe": "Der Berg",
        "nameEn": "The Mountain",
        "posDe": "Substantiv",
        "posEn": "noun",
        "descDe": "Ein riesiger Felsen, der weit in die Wolken ragt und zu schönen Wanderungen einlädt.",
        "descEn": "A huge peak of rock rising high into the clouds where families hike along trails."
    },
    {
        "id": "sonnenbrille",
        "emoji": "🕶️",
        "nameDe": "Die Sonnenbrille",
        "nameEn": "The Sunglasses",
        "posDe": "Substantiv",
        "posEn": "noun",
        "descDe": "Eine dunkle Brille, die deine Augen vor hellem Sonnenlicht schützt.",
        "descEn": "Dark tinted glasses that protect your eyes from the bright sunny glare outside."
    }
]

# Section 2 words with German and English
VEHICLES_WORDS = [
    {
        "id": "auto",
        "emoji": "🚗",
        "nameDe": "Das Auto",
        "nameEn": "The Car",
        "posDe": "Substantiv",
        "posEn": "noun",
        "descDe": "Ein Kraftfahrzeug mit vier Rädern, mit dem Familie und Freunde fahren.",
        "descEn": "A motor vehicle with four wheels used to drive family and friends on trips and errands."
    },
    {
        "id": "gelaendewagen",
        "emoji": "🚙",
        "nameDe": "Der Geländewagen",
        "nameEn": "The SUV",
        "posDe": "Substantiv",
        "posEn": "noun",
        "descDe": "Ein großes, hohes Auto, das auch holprige Wald- und Schotterwege meistert.",
        "descEn": "A larger car built high off the ground that can drive over bumpy dirt trails."
    },
    {
        "id": "rennwagen",
        "emoji": "🏎️",
        "nameDe": "Der Rennwagen",
        "nameEn": "The Racecar",
        "posDe": "Substantiv",
        "posEn": "noun",
        "descDe": "Ein sehr schnelles Auto, das sicher über Rennstrecken saust.",
        "descEn": "A very fast car designed to zoom safely around closed racing tracks."
    },
    {
        "id": "taxi",
        "emoji": "🚕",
        "nameDe": "Das Taxi",
        "nameEn": "The Taxi",
        "posDe": "Substantiv",
        "posEn": "noun",
        "descDe": "Ein auffälliges Auto, das dich gegen Bezahlung direkt an dein Ziel bringt.",
        "descEn": "A bright car you pay to ride inside that takes you directly to your destination."
    },
    {
        "id": "kleinbus",
        "emoji": "🚐",
        "nameDe": "Der Kleinbus",
        "nameEn": "The Minivan",
        "posDe": "Substantiv",
        "posEn": "noun",
        "descDe": "Ein geräumiges Fahrzeug mit Schiebetüren und vielen Sitzen für große Familien.",
        "descEn": "A roomy vehicle with sliding doors and plenty of seats for big families."
    },
    {
        "id": "lastwagen",
        "emoji": "🚚",
        "nameDe": "Der Lastwagen",
        "nameEn": "The Truck",
        "posDe": "Substantiv",
        "posEn": "noun",
        "descDe": "Ein schweres Straßenfahrzeug mit großer Ladefläche für schwere Fracht.",
        "descEn": "A heavy road vehicle with a big open or enclosed bed used to move cargo."
    },
    {
        "id": "bus",
        "emoji": "🚌",
        "nameDe": "Der Bus",
        "nameEn": "The Bus",
        "posDe": "Substantiv",
        "posEn": "noun",
        "descDe": "Ein langes Fahrzeug, das viele Menschen oder Schulkinder mitnimmt.",
        "descEn": "A long vehicle that carries many people or school children along city streets."
    },
    {
        "id": "polizeiauto",
        "emoji": "🚓",
        "nameDe": "Das Polizeiauto",
        "nameEn": "The Police Car",
        "posDe": "Substantiv",
        "posEn": "noun",
        "descDe": "Ein Einsatzwagen mit Blaulicht und Sirene, der Menschen schützt und hilft.",
        "descEn": "An emergency car with flashing blue and red sirens that helps keep people safe."
    },
    {
        "id": "feuerwehrauto",
        "emoji": "🚒",
        "nameDe": "Das Feuerwehrauto",
        "nameEn": "The Fire Truck",
        "posDe": "Substantiv",
        "posEn": "noun",
        "descDe": "Ein großes rotes Fahrzeug mit Drehleiter und Schläuchen zum Löschen.",
        "descEn": "A big red vehicle equipped with ladders and long water hoses to extinguish fires."
    },
    {
        "id": "krankenwagen",
        "emoji": "🚑",
        "nameDe": "Der Krankenwagen",
        "nameEn": "The Ambulance",
        "posDe": "Substantiv",
        "posEn": "noun",
        "descDe": "Ein Rettungsfahrzeug mit lauter Sirene, das verletzte Personen schnell ins Spital bringt.",
        "descEn": "A medical vehicle with loud sirens rushing to bring injured people to the hospital."
    },
    {
        "id": "motorrad",
        "emoji": "🏍️",
        "nameDe": "Das Motorrad",
        "nameEn": "The Motorcycle",
        "posDe": "Substantiv",
        "posEn": "noun",
        "descDe": "Ein motorisiertes Zweirad, bei dem man immer einen Schutzhelm trägt.",
        "descEn": "A two-wheeled motor ride where drivers wear a safety helmet."
    },
    {
        "id": "fahrrad",
        "emoji": "🚲",
        "nameDe": "Das Fahrrad",
        "nameEn": "The Bicycle",
        "posDe": "Substantiv",
        "posEn": "noun",
        "descDe": "Ein Zweirad, das du mit deinen eigenen Füßen über die Pedale antreibst.",
        "descEn": "A two-wheeled ride powered by turning pedals with your feet."
    }
]

CAR_PARTS_WORDS = [
    {
        "id": "rad",
        "emoji": "🛞",
        "nameDe": "Das Rad",
        "nameEn": "The Wheel",
        "posDe": "Substantiv",
        "posEn": "noun",
        "descDe": "Eine runde Felge mit Reifen, die über die Straße rollt, damit das Auto fährt.",
        "descEn": "A round rubber-and-metal rim that rolls across the ground so the car moves."
    },
    {
        "id": "reifen",
        "emoji": "🛞",
        "nameDe": "Der Reifen",
        "nameEn": "The Tire",
        "posDe": "Substantiv",
        "posEn": "noun",
        "descDe": "Der dicke, schwarze Gummiring mit Rillen um das Rad herum.",
        "descEn": "The thick, grooved black rubber ring wrapped around a wheel."
    },
    {
        "id": "windschutzscheibe",
        "emoji": "🪟",
        "nameDe": "Die Windschutzscheibe",
        "nameEn": "The Windshield",
        "posDe": "Substantiv",
        "posEn": "noun",
        "descDe": "Die große Glasscheibe vorne am Auto, die den Fahrtwind abhält.",
        "descEn": "The large glass window at the front of the car that blocks the wind while driving."
    },
    {
        "id": "scheibenwischer",
        "emoji": "🧼",
        "nameDe": "Der Scheibenwischer",
        "nameEn": "The Windshield Wiper",
        "posDe": "Substantiv",
        "posEn": "noun",
        "descDe": "Ein Wischblatt, das hin und her saust, um Regentropfen vom Glas zu putzen.",
        "descEn": "A squeegee blade that swooshes back and forth to clear rain drops from the glass."
    },
    {
        "id": "kindersitz",
        "emoji": "💺",
        "nameDe": "Der Kindersitz",
        "nameEn": "The Car Seat",
        "posDe": "Substantiv",
        "posEn": "noun",
        "descDe": "Ein gepolsterter Sicherheitssitz auf der Rückbank, in dem Kinder sicher mitfahren.",
        "descEn": "A padded safety seat buckled into the back where small kids sit securely."
    },
    {
        "id": "sicherheitsgurt",
        "emoji": "🎗️",
        "nameDe": "Der Sicherheitsgurt",
        "nameEn": "The Seatbelt",
        "posDe": "Substantiv",
        "posEn": "noun",
        "descDe": "Ein starker Gurt, der fest einrastet und dich beim Fahren schützt.",
        "descEn": "A strong strap pulled across your chest and lap that clicks in to keep you safe."
    },
    {
        "id": "lenkrad",
        "emoji": "🎛️",
        "nameDe": "Das Lenkrad",
        "nameEn": "The Steering Wheel",
        "posDe": "Substantiv",
        "posEn": "noun",
        "descDe": "Das runde Rad, mit dem der Fahrer das Auto nach links oder rechts lenkt.",
        "descEn": "The round wheel the driver turns with both hands to guide the car left or right."
    },
    {
        "id": "autoscheinwerfer",
        "emoji": "💡",
        "nameDe": "Der Autoscheinwerfer",
        "nameEn": "The Headlight",
        "posDe": "Substantiv",
        "posEn": "noun",
        "descDe": "Eine helle Lampe vorne am Auto, die nachts die Straße erleuchtet.",
        "descEn": "A bright front lamp switched on to illuminate the dark road ahead."
    },
    {
        "id": "hupe",
        "emoji": "🎺",
        "nameDe": "Die Hupe",
        "nameEn": "The Horn",
        "posDe": "Substantiv",
        "posEn": "noun",
        "descDe": "Ein Knopf im Lenkrad, der laut trötet, um andere zu warnen.",
        "descEn": "A button in the middle of the steering wheel that beeps loudly to warn other drivers."
    },
    {
        "id": "kofferraum",
        "emoji": "🧳",
        "nameDe": "Der Kofferraum",
        "nameEn": "The Trunk",
        "posDe": "Substantiv",
        "posEn": "noun",
        "descDe": "Der Laderaum hinten im Auto für Koffer, Taschen und Einkäufe.",
        "descEn": "The storage space at the back of a car where suitcases and groceries go."
    },
    {
        "id": "tank",
        "emoji": "⛽",
        "nameDe": "Der Tank",
        "nameEn": "The Fuel Tank",
        "posDe": "Substantiv",
        "posEn": "noun",
        "descDe": "Ein eingebauter Behälter für Benzin oder Strom, der dem Auto Kraft verleiht.",
        "descEn": "An internal storage container filled up with gas to give the car energy."
    },
    {
        "id": "rueckspiegel",
        "emoji": "🪞",
        "nameDe": "Der Rückspiegel",
        "nameEn": "The Rearview Mirror",
        "posDe": "Substantiv",
        "posEn": "noun",
        "descDe": "Ein kleiner Spiegel im Auto, mit dem man den Verkehr hinter sich beobachtet.",
        "descEn": "A small glass mirror inside the car that lets the driver watch traffic behind them."
    },
    {
        "id": "autotuer",
        "emoji": "🚪",
        "nameDe": "Die Autotür",
        "nameEn": "The Car Door",
        "posDe": "Substantiv",
        "posEn": "noun",
        "descDe": "Eine seitliche Tür mit Griff, die sich öffnet, damit man einsteigen kann.",
        "descEn": "A side hatch with a handle that clicks open so you can climb inside."
    }
]

TRAFFIC_WORDS = [
    {
        "id": "strasse",
        "emoji": "🛣️",
        "nameDe": "Die Straße",
        "nameEn": "The Road",
        "posDe": "Substantiv",
        "posEn": "noun",
        "descDe": "Ein glatter, befestigter Fahrstreifen, auf dem Autos, Busse und Lastwagen fahren.",
        "descEn": "A smooth, paved strip where cars, buses, and trucks travel."
    },
    {
        "id": "buergersteig",
        "emoji": "🚶",
        "nameDe": "Der Bürgersteig",
        "nameEn": "The Sidewalk",
        "posDe": "Substantiv",
        "posEn": "noun",
        "descDe": "Ein erhöhter Weg neben der Straße, auf dem Fußgänger sicher gehen können.",
        "descEn": "A raised paved path running alongside the street where pedestrians walk safely."
    },
    {
        "id": "ampel",
        "emoji": "🚦",
        "nameDe": "Die Ampel",
        "nameEn": "The Traffic Light",
        "posDe": "Substantiv",
        "posEn": "noun",
        "descDe": "Ein Straßensignal, das rot für Stopp, gelb für Warten und grün für Gehen leuchtet.",
        "descEn": "A tall street signal that shines red for stop, yellow for wait, and green for go."
    },
    {
        "id": "stoppschild",
        "emoji": "🛑",
        "nameDe": "Das Stoppschild",
        "nameEn": "The Stop Sign",
        "posDe": "Substantiv",
        "posEn": "noun",
        "descDe": "Ein achteckiges rotes Schild, das Autos vorschreibt, ganz stehenzubleiben.",
        "descEn": "A red eight-sided metal sign telling cars they must come to a complete standstill."
    },
    {
        "id": "zebrastreifen",
        "emoji": "🦓",
        "nameDe": "Der Zebrastreifen",
        "nameEn": "The Crosswalk",
        "posDe": "Substantiv",
        "posEn": "noun",
        "descDe": "Breite weiße Streifen auf der Straße, über die Kinder sicher queren.",
        "descEn": "Bold white stripes painted on the road where people safely cross to the other side."
    },
    {
        "id": "tankstelle",
        "emoji": "⛽",
        "nameDe": "Die Tankstelle",
        "nameEn": "The Gas Station",
        "posDe": "Substantiv",
        "posEn": "noun",
        "descDe": "Eine Station am Straßenrand mit Zapfsäulen zum Nachtanken oder Laden.",
        "descEn": "A roadside station with pumps where cars stop to refuel or recharge batteries."
    },
    {
        "id": "bruecke",
        "emoji": "🌉",
        "nameDe": "Die Brücke",
        "nameEn": "The Bridge",
        "posDe": "Substantiv",
        "posEn": "noun",
        "descDe": "Ein festes Bauwerk über Flüsse oder Täler, damit Autos über das Wasser fahren.",
        "descEn": "A strong road platform built across rivers or valleys so traffic can drive over water."
    },
    {
        "id": "tunnel",
        "emoji": "🚇",
        "nameDe": "Der Tunnel",
        "nameEn": "The Tunnel",
        "posDe": "Substantiv",
        "posEn": "noun",
        "descDe": "Eine unterirdische Straße, die direkt durch einen Berg oder Hügel gegraben wurde.",
        "descEn": "An underground road carved right through a hill or mountain."
    },
    {
        "id": "parkplatz",
        "emoji": "🅿️",
        "nameDe": "Der Parkplatz",
        "nameEn": "The Parking Lot",
        "posDe": "Substantiv",
        "posEn": "noun",
        "descDe": "Ein flacher befestigter Platz mit Linien, auf dem Autos sicher parken.",
        "descEn": "A flat paved area with painted lines where cars rest when parked."
    },
    {
        "id": "leitkegel",
        "emoji": "🛢️",
        "nameDe": "Der Leitkegel",
        "nameEn": "The Traffic Cone",
        "posDe": "Substantiv",
        "posEn": "noun",
        "descDe": "Ein oranger Kegel auf der Fahrbahn, um Baustellen und Reparaturen abzusichern.",
        "descEn": "A bright orange cone set on the road to mark off construction areas and road repairs."
    }
]

# Section 1 Household words from words.md with English translations
LIVING_ROOM_WORDS = [
    {
        "id": "sofa",
        "emoji": "🛋️",
        "nameDe": "Das Sofa",
        "nameEn": "The Sofa",
        "posDe": "Substantiv",
        "posEn": "noun",
        "descDe": "Ein langes, weiches Polstermöbel im Wohnzimmer, auf dem man gemütlich sitzen oder liegen kann.",
        "descEn": "A long, soft cushioned couch in the living room where you can sit or lie down comfortably."
    },
    {
        "id": "sessel",
        "emoji": "🪑",
        "nameDe": "Der Sessel",
        "nameEn": "The Armchair",
        "posDe": "Substantiv",
        "posEn": "noun",
        "descDe": "Ein bequemer, gepolsterter Einzelsitz mit Armlehnen zum Entspannen.",
        "descEn": "A cozy, padded single seat with armrests for relaxing."
    },
    {
        "id": "couchtisch",
        "emoji": "🪵",
        "nameDe": "Der Couchtisch",
        "nameEn": "The Coffee Table",
        "posDe": "Substantiv",
        "posEn": "noun",
        "descDe": "Ein niedriger kleiner Tisch vor dem Sofa für Bücher oder Getränke.",
        "descEn": "A low table in front of the sofa for books or drinks."
    },
    {
        "id": "fernseher",
        "emoji": "📺",
        "nameDe": "Der Fernseher",
        "nameEn": "The TV",
        "posDe": "Substantiv",
        "posEn": "noun",
        "descDe": "Ein Bildschirm, auf dem man Zeichentrickfilme und Sendungen anschauen kann.",
        "descEn": "A screen where you can watch cartoons and shows."
    },
    {
        "id": "radio",
        "emoji": "📻",
        "nameDe": "Das Radio",
        "nameEn": "The Radio",
        "posDe": "Substantiv",
        "posEn": "noun",
        "descDe": "Ein kleines Gerät, aus dem Musik, Hörspiele und Nachrichten ertönen.",
        "descEn": "A small device that plays music, audio stories, and news."
    },
    {
        "id": "teppich",
        "emoji": "🧶",
        "nameDe": "Der Teppich",
        "nameEn": "The Carpet",
        "posDe": "Substantiv",
        "posEn": "noun",
        "descDe": "Ein weicher Bodenbelag, der die Füße schön warm hält.",
        "descEn": "A soft floor covering that keeps feet warm."
    },
    {
        "id": "bild",
        "emoji": "🖼️",
        "nameDe": "Das Bild",
        "nameEn": "The Picture",
        "posDe": "Substantiv",
        "posEn": "noun",
        "descDe": "Eine bunte Zeichnung oder ein Foto in einem Rahmen an der Wand.",
        "descEn": "A colorful drawing or framed photo on the wall."
    },
    {
        "id": "spiegel",
        "emoji": "🪞",
        "nameDe": "Der Spiegel",
        "nameEn": "The Mirror",
        "posDe": "Substantiv",
        "posEn": "noun",
        "descDe": "Eine glatte Glasfläche, in der man sein eigenes Gesicht sehen kann.",
        "descEn": "A smooth glass surface where you can see your reflection."
    },
    {
        "id": "wanduhr",
        "emoji": "🕰️",
        "nameDe": "Die Wanduhr",
        "nameEn": "The Wall Clock",
        "posDe": "Substantiv",
        "posEn": "noun",
        "descDe": "Ein rundes Gerät mit Zeigern an der Wand, das die Uhrzeit anzeigt.",
        "descEn": "A round clock on the wall that shows the time."
    },
    {
        "id": "zimmerpflanze",
        "emoji": "🪴",
        "nameDe": "Die Zimmerpflanze",
        "nameEn": "The Houseplant",
        "posDe": "Substantiv",
        "posEn": "noun",
        "descDe": "Eine grüne Pflanze im Topf, die im Zimmer wächst.",
        "descEn": "A green potted plant that grows indoors."
    },
    {
        "id": "vase",
        "emoji": "🏺",
        "nameDe": "Die Vase",
        "nameEn": "The Vase",
        "posDe": "Substantiv",
        "posEn": "noun",
        "descDe": "Ein schönes Gefäß mit Wasser für bunte Blumensträuße.",
        "descEn": "A pretty container filled with water for colorful flower bouquets."
    },
    {
        "id": "kerze",
        "emoji": "🕯️",
        "nameDe": "Die Kerze",
        "nameEn": "The Candle",
        "posDe": "Substantiv",
        "posEn": "noun",
        "descDe": "Ein Wachsstab mit einem Docht, der mit einer warmen Flamme leuchtet.",
        "descEn": "A wax stick with a wick that shines with a warm flame."
    },
    {
        "id": "buecherregal",
        "emoji": "📚",
        "nameDe": "Das Bücherregal",
        "nameEn": "The Bookshelf",
        "posDe": "Substantiv",
        "posEn": "noun",
        "descDe": "Ein Regal mit vielen Fächern für Bilder- und Vorlesebücher.",
        "descEn": "A shelf with many compartments for picture and story books."
    },
    {
        "id": "kamin",
        "emoji": "🪵",
        "nameDe": "Der Kamin",
        "nameEn": "The Fireplace",
        "posDe": "Substantiv",
        "posEn": "noun",
        "descDe": "Eine gemauerte Feuerstelle im Haus, die an kalten Tagen wohlige Wärme spendet.",
        "descEn": "A cozy brick hearth that provides warm heat on cold days."
    },
    {
        "id": "lampe",
        "emoji": "💡",
        "nameDe": "Die Lampe",
        "nameEn": "The Lamp",
        "posDe": "Substantiv",
        "posEn": "noun",
        "descDe": "Eine Lichtquelle mit Schirm, die das Zimmer hell erleuchtet.",
        "descEn": "A light with a shade that brightens up the whole room."
    },
    {
        "id": "haustuer",
        "emoji": "🚪",
        "nameDe": "Die Haustür",
        "nameEn": "The Front Door",
        "posDe": "Substantiv",
        "posEn": "noun",
        "descDe": "Die große Eingangstür, durch die man das Haus betritt oder verlässt.",
        "descEn": "The main entrance door used to enter or leave the home."
    },
    {
        "id": "fenster",
        "emoji": "🪟",
        "nameDe": "Das Fenster",
        "nameEn": "The Window",
        "posDe": "Substantiv",
        "posEn": "noun",
        "descDe": "Eine Glasscheibe in der Wand, die Tageslicht hereinlässt.",
        "descEn": "A glass pane in the wall that lets in bright daylight."
    },
    {
        "id": "treppe",
        "emoji": "🪜",
        "nameDe": "Die Treppe",
        "nameEn": "The Stairs",
        "posDe": "Substantiv",
        "posEn": "noun",
        "descDe": "Viele Stufen hintereinander, über die man in den nächsten Stock gelangt.",
        "descEn": "Steps in a row that take you up to the next floor."
    },
    {
        "id": "schluessel",
        "emoji": "🗝️",
        "nameDe": "Der Schlüssel",
        "nameEn": "The Key",
        "posDe": "Substantiv",
        "posEn": "noun",
        "descDe": "Ein kleines Metallwerkzeug zum Auf- und Abschließen von Türen.",
        "descEn": "A small metal tool used to lock and unlock doors."
    },
    {
        "id": "tuerklingel",
        "emoji": "🔔",
        "nameDe": "Die Türklingel",
        "nameEn": "The Doorbell",
        "posDe": "Substantiv",
        "posEn": "noun",
        "descDe": "Ein Knopf neben der Tür, der laut läutet, wenn Besuch da ist.",
        "descEn": "A button next to the door that rings out loud when visitors arrive."
    },
    {
        "id": "garderobe",
        "emoji": "🧥",
        "nameDe": "Die Garderobe",
        "nameEn": "The Coat Rack",
        "posDe": "Substantiv",
        "posEn": "noun",
        "descDe": "Ein Hakenständer im Flur zum Aufhängen von Jacken, Mänteln und Mützen.",
        "descEn": "A stand with hooks in the hallway to hang up jackets, coats, and hats."
    },
    {
        "id": "fussmatte",
        "emoji": "🥾",
        "nameDe": "Die Fußmatte",
        "nameEn": "The Doormat",
        "posDe": "Substantiv",
        "posEn": "noun",
        "descDe": "Eine kleine Matte vor der Tür zum Abstreifen dreckiger Schuhe.",
        "descEn": "A small mat outside the door to wipe muddy shoes."
    }
]

KITCHEN_WORDS = [
    {
        "id": "backofen",
        "emoji": "🍳",
        "nameDe": "Der Backofen",
        "nameEn": "The Oven",
        "posDe": "Substantiv",
        "posEn": "noun",
        "descDe": "Ein heißer Küchenschrank zum Backen von Pizza, Brot und Kuchen.",
        "descEn": "A hot kitchen compartment used to bake pizza, bread, and cakes."
    },
    {
        "id": "herd",
        "emoji": "🔥",
        "nameDe": "Der Herd",
        "nameEn": "The Stove",
        "posDe": "Substantiv",
        "posEn": "noun",
        "descDe": "Eine Kochfläche mit Kochplatten, auf denen Töpfe und Pfannen heiß werden.",
        "descEn": "A stovetop with cooking elements that heat up pots and pans."
    },
    {
        "id": "kuehlschrank",
        "emoji": "🧊",
        "nameDe": "Der Kühlschrank",
        "nameEn": "The Refrigerator",
        "posDe": "Substantiv",
        "posEn": "noun",
        "descDe": "Ein kühler Schrank, der Milch, Butter und Käse frisch hält.",
        "descEn": "A cool cabinet that keeps milk, butter, and cheese fresh."
    },
    {
        "id": "gefrierfach",
        "emoji": "❄️",
        "nameDe": "Das Gefrierfach",
        "nameEn": "The Freezer",
        "posDe": "Substantiv",
        "posEn": "noun",
        "descDe": "Ein eiskaltes Fach, in dem Eiswürfel und Eis am Stiel gefroren bleiben.",
        "descEn": "An ice-cold compartment where ice cubes and popsicles stay frozen."
    },
    {
        "id": "toaster",
        "emoji": "🍞",
        "nameDe": "Der Toaster",
        "nameEn": "The Toaster",
        "posDe": "Substantiv",
        "posEn": "noun",
        "descDe": "Ein Küchengerät mit Schlitzen, das Brotscheiben knusprig braun röstet.",
        "descEn": "A kitchen appliance with slots that toasts bread slices crispy brown."
    },
    {
        "id": "wasserkocher",
        "emoji": "🫖",
        "nameDe": "Der Wasserkocher",
        "nameEn": "The Electric Kettle",
        "posDe": "Substantiv",
        "posEn": "noun",
        "descDe": "Eine Kanne, die Wasser auf Knopfdruck blitzschnell kocht.",
        "descEn": "A pot that boils water quickly at the push of a button."
    },
    {
        "id": "mixer",
        "emoji": "🫗",
        "nameDe": "Der Mixer",
        "nameEn": "The Blender",
        "posDe": "Substantiv",
        "posEn": "noun",
        "descDe": "Ein Gerät mit rotierenden Klingen, das Früchte zu leckeren Smoothies püriert.",
        "descEn": "A machine with spinning blades that blends fruits into tasty smoothies."
    },
    {
        "id": "spuelmaschine",
        "emoji": "🍽️",
        "nameDe": "Die Spülmaschine",
        "nameEn": "The Dishwasher",
        "posDe": "Substantiv",
        "posEn": "noun",
        "descDe": "Ein Automat, der schmutziges Geschirr und Besteck wieder sauber wäscht.",
        "descEn": "An automated machine that washes dirty dishes and silverware sparkling clean."
    },
    {
        "id": "spuele",
        "emoji": "🚰",
        "nameDe": "Die Spüle",
        "nameEn": "The Kitchen Sink",
        "posDe": "Substantiv",
        "posEn": "noun",
        "descDe": "Ein Wasserbecken mit Wasserhahn zum Abwaschen und Händewaschen.",
        "descEn": "A basin with a faucet for washing dishes and washing hands."
    },
    {
        "id": "esstisch",
        "emoji": "🪵",
        "nameDe": "Der Esstisch",
        "nameEn": "The Dining Table",
        "posDe": "Substantiv",
        "posEn": "noun",
        "descDe": "Ein großer Tisch, an dem die ganze Familie zusammen isst.",
        "descEn": "A big table where the whole family gathers to eat meals."
    },
    {
        "id": "stuhl",
        "emoji": "🪑",
        "nameDe": "Der Stuhl",
        "nameEn": "The Chair",
        "posDe": "Substantiv",
        "posEn": "noun",
        "descDe": "Ein Möbelstück mit vier Beinen und einer Lehne für eine Person zum Sitzen.",
        "descEn": "A piece of furniture with four legs and a back for one person to sit."
    },
    {
        "id": "hochstuhl",
        "emoji": "🪑",
        "nameDe": "Der Hochstuhl",
        "nameEn": "The High Chair",
        "posDe": "Substantiv",
        "posEn": "noun",
        "descDe": "Ein hoher Stuhl mit Sicherheitsgurt für Kleinkinder am Esstisch.",
        "descEn": "A tall chair with a safety harness for toddlers at the dining table."
    },
    {
        "id": "kuechenschrank",
        "emoji": "🗄️",
        "nameDe": "Der Küchenschrank",
        "nameEn": "The Kitchen Cabinet",
        "posDe": "Substantiv",
        "posEn": "noun",
        "descDe": "Ein Schrank mit Einlegeböden für Teller, Becher und Lebensmittel.",
        "descEn": "A cupboard with shelves for plates, mugs, and groceries."
    },
    {
        "id": "bratpfanne",
        "emoji": "🥞",
        "nameDe": "Die Bratpfanne",
        "nameEn": "The Frying Pan",
        "posDe": "Substantiv",
        "posEn": "noun",
        "descDe": "Ein flaches Kochgeschirr mit Stiel zum Braten von Pfannkuchen und Eiern.",
        "descEn": "A flat cooking pan with a handle for frying pancakes and eggs."
    },
    {
        "id": "kochtopf",
        "emoji": "🍲",
        "nameDe": "Der Kochtopf",
        "nameEn": "The Cooking Pot",
        "posDe": "Substantiv",
        "posEn": "noun",
        "descDe": "Ein tiefer Topf mit zwei Griffen und Deckel zum Kochen von Nudeln und Suppe.",
        "descEn": "A deep pot with two handles and a lid for boiling pasta and soup."
    },
    {
        "id": "teller",
        "emoji": "🍽️",
        "nameDe": "Der Teller",
        "nameEn": "The Plate",
        "posDe": "Substantiv",
        "posEn": "noun",
        "descDe": "Ein rundes, flaches Geschirrteil, auf das das Essen gelegt wird.",
        "descEn": "A round, flat dish where food is served."
    },
    {
        "id": "schuessel",
        "emoji": "🥣",
        "nameDe": "Die Schüssel",
        "nameEn": "The Bowl",
        "posDe": "Substantiv",
        "posEn": "noun",
        "descDe": "Ein tiefes Gefäß für Müsli, Salat oder Suppe.",
        "descEn": "A deep dish for cereal, salad, or soup."
    },
    {
        "id": "tasse",
        "emoji": "☕",
        "nameDe": "Die Tasse",
        "nameEn": "The Mug",
        "posDe": "Substantiv",
        "posEn": "noun",
        "descDe": "Ein kleiner Trinkbecher mit Henkel für warme Getränke wie Tee oder Kakao.",
        "descEn": "A small cup with a handle for warm drinks like tea or hot cocoa."
    },
    {
        "id": "glas",
        "emoji": "🥛",
        "nameDe": "Das Glas",
        "nameEn": "The Drinking Glass",
        "posDe": "Substantiv",
        "posEn": "noun",
        "descDe": "Ein durchsichtiges Trinkgefäß für Wasser, Milch und Saft.",
        "descEn": "A clear container for drinking water, milk, and juice."
    },
    {
        "id": "gabel",
        "emoji": "🍴",
        "nameDe": "Die Gabel",
        "nameEn": "The Fork",
        "posDe": "Substantiv",
        "posEn": "noun",
        "descDe": "Ein Besteckteil mit Zinken zum Aufspießen von Essen.",
        "descEn": "A utensil with prongs used to pick up food."
    },
    {
        "id": "loeffel",
        "emoji": "🥄",
        "nameDe": "Der Löffel",
        "nameEn": "The Spoon",
        "posDe": "Substantiv",
        "posEn": "noun",
        "descDe": "Ein Esswerkzeug mit kleiner Mulde zum Löffeln von Suppe oder Joghurt.",
        "descEn": "An eating tool with a small scoop for eating soup or yogurt."
    },
    {
        "id": "tafelmesser",
        "emoji": "🔪",
        "nameDe": "Das Tafelmesser",
        "nameEn": "The Butter Knife",
        "posDe": "Substantiv",
        "posEn": "noun",
        "descDe": "Ein Besteckmesser zum Schneiden und Bestreichen von Brot.",
        "descEn": "A table knife used to cut food and spread butter on bread."
    },
    {
        "id": "essstaebchen",
        "emoji": "🥢",
        "nameDe": "Die Essstäbchen",
        "nameEn": "The Chopsticks",
        "posDe": "Substantiv",
        "posEn": "noun",
        "descDe": "Zwei dünne Holzstäbchen, mit denen man Speisen greifen kann.",
        "descEn": "Two thin wooden sticks used to pick up food."
    },
    {
        "id": "kuechentuch",
        "emoji": "🧻",
        "nameDe": "Das Küchentuch",
        "nameEn": "The Paper Towel",
        "posDe": "Substantiv",
        "posEn": "noun",
        "descDe": "Eine Rolle aus saugfähigem Papier zum schnellen Aufwischen von Flecken.",
        "descEn": "A roll of absorbent paper for quickly wiping up spills."
    },
    {
        "id": "obstschale",
        "emoji": "🧺",
        "nameDe": "Die Obstschale",
        "nameEn": "The Fruit Bowl",
        "posDe": "Substantiv",
        "posEn": "noun",
        "descDe": "Eine Schale auf dem Tisch, in der Äpfel, Bananen und Birnen liegen.",
        "descEn": "A bowl on the table holding apples, bananas, and pears."
    },
    {
        "id": "muelleimer",
        "emoji": "🗑️",
        "nameDe": "Der Mülleimer",
        "nameEn": "The Trash Can",
        "posDe": "Substantiv",
        "posEn": "noun",
        "descDe": "Ein Eimer mit Deckel, in den Abfall und Schalen geworfen werden.",
        "descEn": "A bin with a lid where waste and peelings are thrown away."
    }
]

BEDROOM_WORDS = [
    {
        "id": "bett",
        "emoji": "🛏️",
        "nameDe": "Das Bett",
        "nameEn": "The Bed",
        "posDe": "Substantiv",
        "posEn": "noun",
        "descDe": "Ein gemütliches Möbelstück mit Matratze zum Ausruhen und Schlafen.",
        "descEn": "A cozy piece of furniture with a mattress for resting and sleeping."
    },
    {
        "id": "kissen",
        "emoji": "☁️",
        "nameDe": "Das Kissen",
        "nameEn": "The Pillow",
        "posDe": "Substantiv",
        "posEn": "noun",
        "descDe": "Ein weiches Polster, auf das man beim Schlafen den Kopf legt.",
        "descEn": "A soft cushion where you rest your head while sleeping."
    },
    {
        "id": "bettdecke",
        "emoji": "🛌",
        "nameDe": "Die Bettdecke",
        "nameEn": "The Blanket",
        "posDe": "Substantiv",
        "posEn": "noun",
        "descDe": "Eine warme Zudecke, die einen nachts schön warm hält.",
        "descEn": "A warm duvet that keeps you nice and warm at night."
    },
    {
        "id": "nachttisch",
        "emoji": "🪵",
        "nameDe": "Der Nachttisch",
        "nameEn": "The Nightstand",
        "posDe": "Substantiv",
        "posEn": "noun",
        "descDe": "Ein kleiner Tisch direkt neben dem Bett für Leselampe und Wecker.",
        "descEn": "A small table right beside the bed for a lamp and clock."
    },
    {
        "id": "kleiderschrank",
        "emoji": "👗",
        "nameDe": "Der Kleiderschrank",
        "nameEn": "The Wardrobe",
        "posDe": "Substantiv",
        "posEn": "noun",
        "descDe": "Ein großer Schrank mit Türen, in dem Kleider, Hosen und Jacken hängen.",
        "descEn": "A large closet with doors where clothes, pants, and jackets hang."
    },
    {
        "id": "kommode",
        "emoji": "🗄️",
        "nameDe": "Die Kommode",
        "nameEn": "The Dresser",
        "posDe": "Substantiv",
        "posEn": "noun",
        "descDe": "Ein Möbelstück mit mehreren Schubladen für gefaltete Wäsche.",
        "descEn": "A piece of furniture with multiple drawers for folded clothes."
    },
    {
        "id": "kuscheltier",
        "emoji": "🧸",
        "nameDe": "Das Kuscheltier",
        "nameEn": "The Stuffed Animal",
        "posDe": "Substantiv",
        "posEn": "noun",
        "descDe": "Ein weiches Stofftier zum Knuddeln und Einschlafen.",
        "descEn": "A soft plush toy to cuddle and sleep with."
    },
    {
        "id": "spielzeugkiste",
        "emoji": "📦",
        "nameDe": "Die Spielzeugkiste",
        "nameEn": "The Toy Box",
        "posDe": "Substantiv",
        "posEn": "noun",
        "descDe": "Eine große Kiste, in die Spielsachen nach dem Spielen aufgeräumt werden.",
        "descEn": "A large box where toys are packed away after playing."
    },
    {
        "id": "vorhang",
        "emoji": "🪟",
        "nameDe": "Der Vorhang",
        "nameEn": "The Curtain",
        "posDe": "Substantiv",
        "posEn": "noun",
        "descDe": "Ein Stoffbehang am Fenster, der das Zimmer für die Nacht abdunkelt.",
        "descEn": "Fabric hanging over the window to darken the room for bedtime."
    },
    {
        "id": "wecker",
        "emoji": "⏰",
        "nameDe": "Der Wecker",
        "nameEn": "The Alarm Clock",
        "posDe": "Substantiv",
        "posEn": "noun",
        "descDe": "Eine kleine Uhr, die morgens klingelt, damit man pünktlich aufsteht.",
        "descEn": "A small clock that rings in the morning so you wake up on time."
    },
    {
        "id": "nachtlicht",
        "emoji": "🔌",
        "nameDe": "Das Nachtlicht",
        "nameEn": "The Nightlight",
        "posDe": "Substantiv",
        "posEn": "noun",
        "descDe": "Eine sanfte kleine Lampe in der Steckdose, die im Dunkeln leuchtet.",
        "descEn": "A gentle little lamp plugged into the wall that glows in the dark."
    },
    {
        "id": "waeschekorb",
        "emoji": "🧺",
        "nameDe": "Der Wäschekorb",
        "nameEn": "The Laundry Basket",
        "posDe": "Substantiv",
        "posEn": "noun",
        "descDe": "Ein Korb, in dem schmutzige Kleidung bis zum Waschen gesammelt wird.",
        "descEn": "A basket where dirty clothes are collected until wash day."
    },
    {
        "id": "sockenschublade",
        "emoji": "🧦",
        "nameDe": "Die Sockenschublade",
        "nameEn": "The Sock Drawer",
        "posDe": "Substantiv",
        "posEn": "noun",
        "descDe": "Ein Ausziehfach im Schrank speziell für Socken und Strumpfhosen.",
        "descEn": "A drawer in the dresser specially for socks and tights."
    },
    {
        "id": "kinderschreibtisch",
        "emoji": "🪑",
        "nameDe": "Der Kinderschreibtisch",
        "nameEn": "The Child Desk",
        "posDe": "Substantiv",
        "posEn": "noun",
        "descDe": "Ein kleiner Arbeitstisch zum Malen, Basteln und Schreiben.",
        "descEn": "A small desk for coloring, crafting, and writing."
    },
    {
        "id": "puppe",
        "emoji": "🪆",
        "nameDe": "Die Puppe",
        "nameEn": "The Doll",
        "posDe": "Substantiv",
        "posEn": "noun",
        "descDe": "Eine kleine Spielfigur aus Stoff oder Plastik zum Umsorgen und Spielen.",
        "descEn": "A small toy figure made of fabric or plastic to care for and play with."
    },
    {
        "id": "puzzle",
        "emoji": "🧩",
        "nameDe": "Das Puzzle",
        "nameEn": "The Jigsaw Puzzle",
        "posDe": "Substantiv",
        "posEn": "noun",
        "descDe": "Ein Geduldsspiel, bei dem viele Teile zu einem fertigen Bild zusammengefügt werden.",
        "descEn": "A game where many jigsaw pieces fit together into a picture."
    }
]

BATHROOM_WORDS = [
    {
        "id": "badewanne",
        "emoji": "🛁",
        "nameDe": "Die Badewanne",
        "nameEn": "The Bathtub",
        "posDe": "Substantiv",
        "posEn": "noun",
        "descDe": "Ein langes Becken, das man mit warmem Schaumwasser zum Baden füllt.",
        "descEn": "A long tub filled with warm bubbly water for taking a bath."
    },
    {
        "id": "dusche",
        "emoji": "🚿",
        "nameDe": "Die Dusche",
        "nameEn": "The Shower",
        "posDe": "Substantiv",
        "posEn": "noun",
        "descDe": "Eine Vorrichtung, aus der von oben warmes Wasser wie Regen herabsprudelt.",
        "descEn": "A stall where warm water sprinkles down like rain from above."
    },
    {
        "id": "toilette",
        "emoji": "🚽",
        "nameDe": "Die Toilette",
        "nameEn": "The Toilet",
        "posDe": "Substantiv",
        "posEn": "noun",
        "descDe": "Eine weiße Schüssel mit Brille, Deckel und Wasserspülung.",
        "descEn": "A white bowl with a seat, lid, and flushing water."
    },
    {
        "id": "zahnbuerste",
        "emoji": "🪥",
        "nameDe": "Die Zahnbürste",
        "nameEn": "The Toothbrush",
        "posDe": "Substantiv",
        "posEn": "noun",
        "descDe": "Eine kleine Borstenbürste, mit der die Zähne blitzblank geputzt werden.",
        "descEn": "A small bristled brush used to brush your teeth sparkling clean."
    },
    {
        "id": "zahnpasta",
        "emoji": "🪥",
        "nameDe": "Die Zahnpasta",
        "nameEn": "The Toothpaste",
        "posDe": "Substantiv",
        "posEn": "noun",
        "descDe": "Eine cremige Paste aus der Tube für gesunde Zähne.",
        "descEn": "A creamy paste squeezed from a tube for healthy teeth."
    },
    {
        "id": "seife",
        "emoji": "🧼",
        "nameDe": "Die Seife",
        "nameEn": "The Bar of Soap",
        "posDe": "Substantiv",
        "posEn": "noun",
        "descDe": "Ein duftendes Stück, das mit Wasser schäumt und die Hände wäscht.",
        "descEn": "A fragrant bar that lathers with water to clean your hands."
    },
    {
        "id": "fluessigseife",
        "emoji": "🧴",
        "nameDe": "Die Flüssigseife",
        "nameEn": "The Liquid Soap",
        "posDe": "Substantiv",
        "posEn": "noun",
        "descDe": "Eine Seife im Pumpspender zum einfachen Händewaschen.",
        "descEn": "Soap in a pump dispenser for easy handwashing."
    },
    {
        "id": "shampoo",
        "emoji": "🧴",
        "nameDe": "Das Shampoo",
        "nameEn": "The Shampoo",
        "posDe": "Substantiv",
        "posEn": "noun",
        "descDe": "Ein Haarwaschmittel, das auf dem Kopf herrlich aufschäumt.",
        "descEn": "Hair wash soap that bubbles up in rich suds on your head."
    },
    {
        "id": "handtuch",
        "emoji": "🧖",
        "nameDe": "Das Handtuch",
        "nameEn": "The Bath Towel",
        "posDe": "Substantiv",
        "posEn": "noun",
        "descDe": "Ein weiches Tuch aus Frottee zum Abtrocknen nach dem Waschen.",
        "descEn": "A soft terrycloth towel used for drying off after washing."
    },
    {
        "id": "kamm",
        "emoji": "🪒",
        "nameDe": "Der Kamm",
        "nameEn": "The Comb",
        "posDe": "Substantiv",
        "posEn": "noun",
        "descDe": "Ein flaches Werkzeug mit Zinken zum Ordnen und Entwirren der Haare.",
        "descEn": "A flat tool with teeth used to untangle and style hair."
    },
    {
        "id": "haarfaerbuerste",
        "emoji": "🪮",
        "nameDe": "Die Haarbürste",
        "nameEn": "The Hairbrush",
        "posDe": "Substantiv",
        "posEn": "noun",
        "descDe": "Eine Bürste mit Griff und weichen Borsten zum Kämmen der Haare.",
        "descEn": "A brush with a handle and soft bristles to brush through hair."
    },
    {
        "id": "foehn",
        "emoji": "💨",
        "nameDe": "Der Föhn",
        "nameEn": "The Hair Dryer",
        "posDe": "Substantiv",
        "posEn": "noun",
        "descDe": "Ein elektrisches Gebläse, das warme Luft pustet, um nasse Haare zu trocknen.",
        "descEn": "An electric blower that blows warm air to dry wet hair."
    },
    {
        "id": "toilettenpapier",
        "emoji": "🧻",
        "nameDe": "Das Toilettenpapier",
        "nameEn": "The Toilet Paper",
        "posDe": "Substantiv",
        "posEn": "noun",
        "descDe": "Weiches Rollenpapier für das Badezimmer.",
        "descEn": "Soft rolled paper for the bathroom."
    },
    {
        "id": "waschbecken",
        "emoji": "🚰",
        "nameDe": "Das Waschbecken",
        "nameEn": "The Bathroom Sink",
        "posDe": "Substantiv",
        "posEn": "noun",
        "descDe": "Eine Keramikschale mit Wasserhahn zum Gesicht- und Händewaschen.",
        "descEn": "A ceramic basin with a faucet for washing your face and hands."
    },
    {
        "id": "badeschwamm",
        "emoji": "🧼",
        "nameDe": "Der Badeschwamm",
        "nameEn": "The Bath Sponge",
        "posDe": "Substantiv",
        "posEn": "noun",
        "descDe": "Ein weicher Schwamm, der Wasser saugt und die Haut sanft einseift.",
        "descEn": "A soft sponge that soaks up water and gently soaps your skin."
    },
    {
        "id": "schemel",
        "emoji": "🪜",
        "nameDe": "Der Schemel",
        "nameEn": "The Step Stool",
        "posDe": "Substantiv",
        "posEn": "noun",
        "descDe": "Eine kleine Tritthilfe, damit Kinder den Wasserhahn gut erreichen können.",
        "descEn": "A small step so kids can easily reach the sink and faucet."
    },
    {
        "id": "koerpercreme",
        "emoji": "🧴",
        "nameDe": "Die Körpercreme",
        "nameEn": "The Body Lotion",
        "posDe": "Substantiv",
        "posEn": "noun",
        "descDe": "Eine sanfte Lotion, die trockene Haut wieder weich pflegt.",
        "descEn": "A gentle moisturizer that keeps dry skin soft and smooth."
    },
    {
        "id": "badevorleger",
        "emoji": "🛁",
        "nameDe": "Der Badevorleger",
        "nameEn": "The Bath Mat",
        "posDe": "Substantiv",
        "posEn": "noun",
        "descDe": "Eine rutschfeste Matte vor der Wanne für warme, sichere Füße.",
        "descEn": "A non-slip mat in front of the tub for warm, safe feet."
    }
]

CLEANING_WORDS = [
    {
        "id": "waschmaschine",
        "emoji": "🧺",
        "nameDe": "Die Waschmaschine",
        "nameEn": "The Washing Machine",
        "posDe": "Substantiv",
        "posEn": "noun",
        "descDe": "Ein großes Gerät, das dreckige Kleidung mit Wasser und Seife schleudert.",
        "descEn": "A large machine that spins dirty clothes with water and detergent."
    },
    {
        "id": "waeschetrockner",
        "emoji": "💨",
        "nameDe": "Der Wäschetrockner",
        "nameEn": "The Clothes Dryer",
        "posDe": "Substantiv",
        "posEn": "noun",
        "descDe": "Eine Maschine, die nasse Wäsche mit warmer Luft trocken pustet.",
        "descEn": "A machine that tumbles wet laundry with warm air until dry."
    },
    {
        "id": "besen",
        "emoji": "🧹",
        "nameDe": "Der Besen",
        "nameEn": "The Broom",
        "posDe": "Substantiv",
        "posEn": "noun",
        "descDe": "Ein langer Stiel mit Borsten zum Fegen von Krümeln und Schmutz.",
        "descEn": "A long handle with bristles for sweeping up crumbs and dirt."
    },
    {
        "id": "kehrblech",
        "emoji": "🪣",
        "nameDe": "Das Kehrblech",
        "nameEn": "The Dustpan",
        "posDe": "Substantiv",
        "posEn": "noun",
        "descDe": "Eine flache Schaufel, auf die der Schmutz gekehrt wird.",
        "descEn": "A flat pan onto which dirt is swept."
    },
    {
        "id": "wischmopp",
        "emoji": "🧽",
        "nameDe": "Der Wischmopp",
        "nameEn": "The Mop",
        "posDe": "Substantiv",
        "posEn": "noun",
        "descDe": "Ein langer Stab mit Fransen zum feuchten Aufwischen von Fußböden.",
        "descEn": "A long pole with yarn strands for wet-mopping floors."
    },
    {
        "id": "putzeimer",
        "emoji": "🪣",
        "nameDe": "Der Putzeimer",
        "nameEn": "The Cleaning Bucket",
        "posDe": "Substantiv",
        "posEn": "noun",
        "descDe": "Ein Behälter mit Henkel für warmes Putzwasser.",
        "descEn": "A bucket with a handle filled with warm soapy water for mopping."
    },
    {
        "id": "staubsauger",
        "emoji": "🔌",
        "nameDe": "Der Staubsauger",
        "nameEn": "The Vacuum Cleaner",
        "posDe": "Substantiv",
        "posEn": "noun",
        "descDe": "Ein rollendes Sauggerät, das Staub und Krümel vom Boden schluckt.",
        "descEn": "A rolling suction machine that swallows dust and crumbs from floors."
    },
    {
        "id": "waescheleine",
        "emoji": "🧺",
        "nameDe": "Die Wäscheleine",
        "nameEn": "The Clothesline",
        "posDe": "Substantiv",
        "posEn": "noun",
        "descDe": "Ein gespanntes Seil im Garten oder Keller zum Trocknen von Wäsche.",
        "descEn": "A rope stretched outdoors or in the basement for drying wet laundry."
    },
    {
        "id": "waescheklammer",
        "emoji": "🧷",
        "nameDe": "Die Wäscheklammer",
        "nameEn": "The Clothespin",
        "posDe": "Substantiv",
        "posEn": "noun",
        "descDe": "Eine kleine Holzklemme, die Kleidung auf der Leine festhält.",
        "descEn": "A small wooden clip that holds clothes firmly on the line."
    },
    {
        "id": "buegeleisen",
        "emoji": "👔",
        "nameDe": "Das Bügeleisen",
        "nameEn": "The Clothes Iron",
        "posDe": "Substantiv",
        "posEn": "noun",
        "descDe": "Ein heißes Gerät mit glatter Sohle, das Falten aus Kleidung glättet.",
        "descEn": "A heated appliance with a smooth base that presses wrinkles out of clothes."
    },
    {
        "id": "buegelbrett",
        "emoji": "🪵",
        "nameDe": "Das Bügelbrett",
        "nameEn": "The Ironing Board",
        "posDe": "Substantiv",
        "posEn": "noun",
        "descDe": "Ein klappbarer Tisch mit Stoffbezug, auf dem gebügelt wird.",
        "descEn": "A foldable padded board used for ironing clothes."
    },
    {
        "id": "putzschwamm",
        "emoji": "🧽",
        "nameDe": "Der Putzschwamm",
        "nameEn": "The Cleaning Sponge",
        "posDe": "Substantiv",
        "posEn": "noun",
        "descDe": "Ein zweifarbiger Schaumstoffschwamm zum Scheuern von Waschbecken und Oberflächen.",
        "descEn": "A two-sided sponge for scrubbing sinks and surfaces."
    },
    {
        "id": "gummihandschuhe",
        "emoji": "🧤",
        "nameDe": "Die Gummihandschuhe",
        "nameEn": "The Rubber Gloves",
        "posDe": "Substantiv",
        "posEn": "noun",
        "descDe": "Wasserdichte Handschuhe, die die Hände beim Putzen schützen.",
        "descEn": "Waterproof gloves that protect your hands while cleaning."
    }
]

GARDEN_WORDS = [
    {
        "id": "blumentopf",
        "emoji": "🪴",
        "nameDe": "Der Blumentopf",
        "nameEn": "The Flower Pot",
        "posDe": "Substantiv",
        "posEn": "noun",
        "descDe": "Ein runder Topf aus Ton oder Kunststoff für bunte Gartenblumen.",
        "descEn": "A round pot made of clay or plastic for colorful garden flowers."
    },
    {
        "id": "gartenschlauch",
        "emoji": "🚿",
        "nameDe": "Der Gartenschlauch",
        "nameEn": "The Garden Hose",
        "posDe": "Substantiv",
        "posEn": "noun",
        "descDe": "Ein langer, biegsamer Schlauch zum Gießen von Wiese und Beeten.",
        "descEn": "A long, flexible hose used to water lawns and plant beds."
    },
    {
        "id": "giesskanne",
        "emoji": "🪣",
        "nameDe": "Die Gießkanne",
        "nameEn": "The Watering Can",
        "posDe": "Substantiv",
        "posEn": "noun",
        "descDe": "Ein tragbarer Wasserbehälter mit Brausemund für durstige Pflanzen.",
        "descEn": "A portable water container with a spout for thirsty plants."
    },
    {
        "id": "rasenmaeher",
        "emoji": "🚜",
        "nameDe": "Der Rasenmäher",
        "nameEn": "The Lawn Mower",
        "posDe": "Substantiv",
        "posEn": "noun",
        "descDe": "Ein fahrbares Gerät, das langes Gras im Garten kurz schneidet.",
        "descEn": "A wheeled machine that trims tall garden grass short and neat."
    },
    {
        "id": "rechen",
        "emoji": "🌾",
        "nameDe": "Der Rechen",
        "nameEn": "The Garden Rake",
        "posDe": "Substantiv",
        "posEn": "noun",
        "descDe": "Ein Gartengerät mit Zinken zum Zusammenharken von trockenem Herbstlaub.",
        "descEn": "A tool with prongs for raking together dry autumn leaves."
    },
    {
        "id": "gartenbank",
        "emoji": "🪵",
        "nameDe": "Die Gartenbank",
        "nameEn": "The Garden Bench",
        "posDe": "Substantiv",
        "posEn": "noun",
        "descDe": "Eine stabile Holzbank im Freien zum Sitzen unter Bäumen.",
        "descEn": "A sturdy outdoor bench for resting under shady trees."
    },
    {
        "id": "gartentor",
        "emoji": "🚪",
        "nameDe": "Das Gartentor",
        "nameEn": "The Garden Gate",
        "posDe": "Substantiv",
        "posEn": "noun",
        "descDe": "Eine kleine Tür im Zaun, durch die man in den Garten gelangt.",
        "descEn": "A small door in the fence that opens into the yard."
    },
    {
        "id": "leiter",
        "emoji": "🪜",
        "nameDe": "Die Leiter",
        "nameEn": "The Ladder",
        "posDe": "Substantiv",
        "posEn": "noun",
        "descDe": "Zwei Holme mit Sprossen zum Hochklettern an Bäumen oder Wänden.",
        "descEn": "Two rails with rungs used for climbing up high to trees or walls."
    },
    {
        "id": "hammer",
        "emoji": "🔨",
        "nameDe": "Der Hammer",
        "nameEn": "The Hammer",
        "posDe": "Substantiv",
        "posEn": "noun",
        "descDe": "Ein schweres Werkzeug aus Metall, mit dem Nägel in Holz geschlagen werden.",
        "descEn": "A heavy metal tool used for driving nails into wood."
    },
    {
        "id": "schraubenzieher",
        "emoji": "🪛",
        "nameDe": "Der Schraubenzieher",
        "nameEn": "The Screwdriver",
        "posDe": "Substantiv",
        "posEn": "noun",
        "descDe": "Ein schmales Handwerkzeug zum Hineindrehen und Festziehen von Schrauben.",
        "descEn": "A narrow hand tool used for turning and tightening screws."
    },
    {
        "id": "werkzeugkasten",
        "emoji": "🧰",
        "nameDe": "Der Werkzeugkasten",
        "nameEn": "The Toolbox",
        "posDe": "Substantiv",
        "posEn": "noun",
        "descDe": "Ein robuster Koffer, in dem Zangen, Schrauben und Nägel verstaut sind.",
        "descEn": "A sturdy case where pliers, screws, and nails are kept organized."
    },
    {
        "id": "fahrrad_garten",
        "emoji": "🚲",
        "nameDe": "Das Fahrrad",
        "nameEn": "The Bicycle",
        "posDe": "Substantiv",
        "posEn": "noun",
        "descDe": "Ein Fahrzeug mit zwei Rädern, Lenker und Pedalen zum Fahren.",
        "descEn": "A two-wheeled ride with pedals and handlebars for cycling."
    },
    {
        "id": "tretroller",
        "emoji": "🛴",
        "nameDe": "Der Tretroller",
        "nameEn": "The Kick Scooter",
        "posDe": "Substantiv",
        "posEn": "noun",
        "descDe": "Ein schmales Brett mit Lenkstange und Rädern, das man mit dem Fuß anschiebt.",
        "descEn": "A narrow deck on wheels with handlebars that you push with your foot."
    },
    {
        "id": "briefkasten",
        "emoji": "📬",
        "nameDe": "Der Briefkasten",
        "nameEn": "The Mailbox",
        "posDe": "Substantiv",
        "posEn": "noun",
        "descDe": "Ein Kasten am Eingang, in den der Briefträger Post und Zeitungen einwirft.",
        "descEn": "A box at the front entrance where the mail carrier drops letters and papers."
    }
]

DATA = {
    "version": "1.0",
    "categories": CATEGORIES,
    "words": {
        "school": SCHOOL_WORDS,
        "vacation": VACATION_WORDS,
        "vehicles": VEHICLES_WORDS,
        "car_parts": CAR_PARTS_WORDS,
        "traffic": TRAFFIC_WORDS,
        "living_room": LIVING_ROOM_WORDS,
        "kitchen": KITCHEN_WORDS,
        "bedroom": BEDROOM_WORDS,
        "bathroom": BATHROOM_WORDS,
        "cleaning": CLEANING_WORDS,
        "garden": GARDEN_WORDS
    }
}

def main():
    json_str = json.dumps(DATA, ensure_ascii=False, indent=2)

    preschool_path = os.path.join(ROOT_DIR, 'preschool-games', 'words.json')
    with open(preschool_path, 'w', encoding='utf-8') as f:
        f.write(json_str + '\n')
    print(f"Wrote {len(DATA['words'])} categories to {preschool_path}")

    root_path = os.path.join(ROOT_DIR, 'words.json')
    with open(root_path, 'w', encoding='utf-8') as f:
        f.write(json_str + '\n')
    print(f"Wrote {len(DATA['words'])} categories to {root_path}")

if __name__ == '__main__':
    main()
