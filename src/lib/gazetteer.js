import { EARTH_RADIUS as R, latLonToDirection } from './geo.js';

/** Names for things, so that you can tell what you're looking at on the far side of the world */

const CITIES = `Melbourne -37.8 145; Sydney -33.9 151.2; Brisbane -27.5 153; Adelaide -34.9 138.6; Perth -32 115.9; Hobart -42.9 147.3
Darwin -12.5 130.8; Alice Springs -23.7 133.9; Cairns -16.9 145.8; Canberra -35.3 149.1; Auckland -36.9 174.8; Wellington -41.3 174.8
Christchurch -43.5 172.6; Port Moresby -9.4 147.2; Suva -18.1 178.4; Nouméa -22.3 166.4; Honolulu 21.3 -157.9; Papeete -17.5 -149.6; Apia -13.8 -171.8
Tokyo 35.7 139.7; Osaka 34.7 135.5; Sapporo 43.1 141.4; Fukuoka 33.6 130.4; Nagoya 35.2 136.9; Seoul 37.6 127; Busan 35.2 129.1; Pyongyang 39 125.8
Beijing 39.9 116.4; Shanghai 31.2 121.5; Guangzhou 23.1 113.3; Hong Kong 22.3 114.2; Chengdu 30.7 104.1; Chongqing 29.6 106.6; Wuhan 30.6 114.3
Xi’an 34.3 108.9; Harbin 45.8 126.5; Shenyang 41.8 123.4; Ürümqi 43.8 87.6; Lhasa 29.7 91.1; Kunming 25 102.7; Taipei 25 121.5; Ulaanbaatar 47.9 106.9
Vladivostok 43.1 131.9; Manila 14.6 121; Cebu 10.3 123.9; Davao 7.1 125.6; Hanoi 21 105.8; Ho Chi Minh City 10.8 106.7; Phnom Penh 11.6 104.9
Bangkok 13.8 100.5; Chiang Mai 18.8 99; Vientiane 18 102.6; Yangon 16.8 96.2; Mandalay 22 96.1; Kuala Lumpur 3.1 101.7; Singapore 1.35 103.8
Jakarta -6.2 106.8; Surabaya -7.3 112.7; Denpasar -8.65 115.2; Makassar -5.1 119.4; Medan 3.6 98.7; Balikpapan -1.3 116.8; Jayapura -2.5 140.7; Dili -8.6 125.6
Delhi 28.6 77.2; Mumbai 19.1 72.9; Kolkata 22.6 88.4; Chennai 13.1 80.3; Bengaluru 13 77.6; Hyderabad 17.4 78.5; Ahmedabad 23 72.6; Dhaka 23.8 90.4
Karachi 24.9 67; Lahore 31.5 74.3; Islamabad 33.7 73.1; Kabul 34.5 69.2; Kathmandu 27.7 85.3; Colombo 6.9 79.9; Malé 4.2 73.5
Tashkent 41.3 69.2; Almaty 43.2 76.9; Astana 51.2 71.4; Ashgabat 37.9 58.4; Baku 40.4 49.9; Tbilisi 41.7 44.8; Yerevan 40.2 44.5
Moscow 55.8 37.6; Saint Petersburg 59.9 30.3; Kazan 55.8 49.1; Yekaterinburg 56.8 60.6; Novosibirsk 55 82.9; Krasnoyarsk 56 92.9; Irkutsk 52.3 104.3
Yakutsk 62 129.7; Murmansk 69 33.1; Norilsk 69.3 88.2; Magadan 59.6 150.8; Petropavlovsk-Kamchatsky 53 158.6; Volgograd 48.7 44.5; Sochi 43.6 39.7
Tehran 35.7 51.4; Baghdad 33.3 44.4; Riyadh 24.7 46.7; Jeddah 21.5 39.2; Kuwait City 29.4 48; Doha 25.3 51.5; Dubai 25.2 55.3; Muscat 23.6 58.4
Sana’a 15.4 44.2; Aden 12.8 45; Damascus 33.5 36.3; Beirut 33.9 35.5; Amman 32 35.9; Jerusalem 31.8 35.2; Tel Aviv 32.1 34.8; Istanbul 41 29
Ankara 39.9 32.9; Izmir 38.4 27.1; Shiraz 29.6 52.5; Cairo 30 31.2; Alexandria 31.2 29.9; Aswan 24.1 32.9; Khartoum 15.6 32.5; Addis Ababa 9 38.7
Asmara 15.3 38.9; Djibouti 11.6 43.1; Mogadishu 2 45.3; Nairobi -1.3 36.8; Kampala 0.3 32.6; Kigali -2 30.1; Dar es Salaam -6.8 39.3; Lusaka -15.4 28.3
Harare -17.8 31; Lilongwe -14 33.8; Maputo -26 32.6; Antananarivo -18.9 47.5; Johannesburg -26.2 28; Cape Town -33.9 18.4; Durban -29.9 31
Gaborone -24.7 25.9; Windhoek -22.6 17.1; Luanda -8.8 13.2; Kinshasa -4.3 15.3; Lubumbashi -11.7 27.5; Libreville 0.4 9.5; Yaoundé 3.9 11.5; Bangui 4.4 18.6
N’Djamena 12.1 15; Lagos 6.5 3.4; Abuja 9.1 7.5; Kano 12 8.5; Accra 5.6 -0.2; Abidjan 5.3 -4; Monrovia 6.3 -10.8; Freetown 8.5 -13.2; Conakry 9.5 -13.7
Dakar 14.7 -17.4; Bamako 12.7 -8; Timbuktu 16.8 -3; Ouagadougou 12.4 -1.5; Niamey 13.5 2.1; Nouakchott 18.1 -16; Casablanca 33.6 -7.6; Marrakesh 31.6 -8
Algiers 36.8 3.1; Tunis 36.8 10.2; Tripoli 32.9 13.2; Benghazi 32.1 20.1; Port Louis -20.2 57.5; London 51.5 -0.1; Manchester 53.5 -2.2; Edinburgh 56 -3.2
Dublin 53.3 -6.3; Reykjavík 64.1 -21.9; Paris 48.9 2.4; Lyon 45.8 4.8; Marseille 43.3 5.4; Bordeaux 44.8 -0.6; Brest 48.4 -4.5; Madrid 40.4 -3.7
Barcelona 41.4 2.2; Valencia 39.5 -0.4; Seville 37.4 -6; Bilbao 43.3 -2.9; Lisbon 38.7 -9.1; Porto 41.1 -8.6; Ponta Delgada 37.7 -25.7; Funchal 32.7 -16.9
Las Palmas 28.1 -15.4; Brussels 50.9 4.4; Amsterdam 52.4 4.9; Cologne 50.9 7; Hamburg 53.6 10; Berlin 52.5 13.4; Frankfurt 50.1 8.7; Munich 48.1 11.6
Zürich 47.4 8.5; Geneva 46.2 6.1; Milan 45.5 9.2; Venice 45.4 12.3; Rome 41.9 12.5; Naples 40.9 14.3; Palermo 38.1 13.4; Cagliari 39.2 9.1; Vienna 48.2 16.4
Prague 50.1 14.4; Warsaw 52.2 21; Kraków 50.1 19.9; Budapest 47.5 19; Belgrade 44.8 20.5; Zagreb 45.8 16; Sarajevo 43.9 18.4; Bucharest 44.4 26.1
Sofia 42.7 23.3; Athens 38 23.7; Heraklion 35.3 25.1; Nicosia 35.2 33.4; Valletta 35.9 14.5; Kyiv 50.5 30.5; Odesa 46.5 30.7; Lviv 49.8 24; Minsk 53.9 27.6
Vilnius 54.7 25.3; Riga 57 24.1; Tallinn 59.4 24.8; Helsinki 60.2 24.9; Stockholm 59.3 18.1; Gothenburg 57.7 12; Oslo 59.9 10.8; Bergen 60.4 5.3
Trondheim 63.4 10.4; Tromsø 69.7 19; Copenhagen 55.7 12.6; Longyearbyen 78.2 15.6; Tórshavn 62 -6.8
New York 40.7 -74; Boston 42.4 -71.1; Philadelphia 40 -75.2; Washington 38.9 -77; Atlanta 33.7 -84.4; Miami 25.8 -80.2; New Orleans 30 -90.1; Houston 29.8 -95.4
Dallas 32.8 -96.8; Chicago 41.9 -87.6; Detroit 42.3 -83; Minneapolis 45 -93.3; St. Louis 38.6 -90.2; Denver 39.7 -105; Salt Lake City 40.8 -111.9
Phoenix 33.4 -112.1; Las Vegas 36.2 -115.1; Los Angeles 34.1 -118.2; San Francisco 37.8 -122.4; Portland 45.5 -122.7; Seattle 47.6 -122.3; Vancouver 49.3 -123.1
Calgary 51 -114.1; Winnipeg 49.9 -97.1; Toronto 43.7 -79.4; Montréal 45.5 -73.6; Québec 46.8 -71.2; Halifax 44.6 -63.6; St. John’s 47.6 -52.7
Yellowknife 62.5 -114.4; Whitehorse 60.7 -135.1; Iqaluit 63.8 -68.5; Anchorage 61.2 -149.9; Fairbanks 64.8 -147.7; Nuuk 64.2 -51.7
Mexico City 19.4 -99.1; Guadalajara 20.7 -103.3; Monterrey 25.7 -100.3; Tijuana 32.5 -117; Mérida 21 -89.6; Havana 23.1 -82.4; Kingston 18 -76.8
Port-au-Prince 18.5 -72.3; Santo Domingo 18.5 -69.9; San Juan 18.5 -66.1; Bridgetown 13.1 -59.6; Guatemala City 14.6 -90.5; Managua 12.1 -86.3
San José 9.9 -84.1; Panama City 9 -79.5; Bogotá 4.7 -74.1; Medellín 6.3 -75.6; Caracas 10.5 -66.9; Georgetown 6.8 -58.2; Cayenne 4.9 -52.3; Quito -0.2 -78.5
Guayaquil -2.2 -79.9; Lima -12 -77; Cusco -13.5 -72; Iquitos -3.7 -73.3; La Paz -16.5 -68.1; Santa Cruz -17.8 -63.2; Manaus -3.1 -60; Belém -1.5 -48.5
Fortaleza -3.7 -38.5; Recife -8.1 -34.9; Salvador -13 -38.5; Brasília -15.8 -47.9; Belo Horizonte -19.9 -43.9; Rio de Janeiro -22.9 -43.2; São Paulo -23.5 -46.6
Porto Alegre -30 -51.2; Asunción -25.3 -57.6; Montevideo -34.9 -56.2; Buenos Aires -34.6 -58.4; Córdoba -31.4 -64.2; Mendoza -32.9 -68.8; Santiago -33.4 -70.7
Antofagasta -23.7 -70.4; Punta Arenas -53.2 -70.9; Ushuaia -54.8 -68.3; Stanley -51.7 -57.9`;

// Landmarks, with how far off they still count, in km
const LANDMARKS = `Cape Otway Lighthouse -38.8568 143.5119 25; Ponta do Albernaz 39.52 -31.2358 25; Mount Everest 27.99 86.92 45; K2 35.88 76.51 45
Kilimanjaro -3.07 37.36 45; Mont Blanc 45.83 6.86 30; Mount Fuji 35.36 138.73 30; Aconcagua -32.65 -70.01 45; Denali 63.07 -151 60; the Grand Canyon 36.1 -112.1 60
Uluru -25.34 131.04 60; Victoria Falls -17.92 25.86 50; the Galápagos -0.6 -90.8 160; Easter Island -27.1 -109.4 120; Saint Helena -16 -5.7 120
Ascension Island -7.9 -14.4 120; Tristan da Cunha -37.1 -12.3 150; Kerguelen -49.3 69.5 170; Socotra 12.5 53.9 120; Lake Baikal 53.5 108.1 230
Lake Victoria -1 33 170; Lake Superior 47.7 -87.5 210; the Great Barrier Reef -18.3 147.7 200; the mouth of the Amazon 0.3 -50 200; Cape Horn -56 -67.3 90
the Strait of Gibraltar 36 -5.6 60; the Suez Canal 30.5 32.3 60; the Bering Strait 65.8 -169 130; Tasmania -42 146.6 170; Iceland 64.9 -18.6 260; Corsica 42.1 9.1 90
the Azores 38.6 -28.5 260; Svalbard 78.8 18 280; the Aral Sea 45 59.5 180; the North Pole 90 0 350; the South Pole -90 0 350; the Chagos Islands -6.5 72 150
Bermuda 32.3 -64.8 120; South Georgia -54.4 -36.7 150; Hawaiʻi 19.6 -155.5 130; New Caledonia -21.3 165.4 200; Sri Lanka 7.6 80.7 170; Hainan 19.2 109.8 130`;

// Broad regions, with their rough size in km
const REGIONS = `the Sahara 23 10 1100; the Sahara 22 -6 900; the Sahara 24 27 700; the Arabian Desert 21 48 650; the Gobi 43 105 650; the Taklamakan 39 83 450
the Kalahari -23 22 480; the Namib -23 15 220; the Amazon -5 -63 1000; the Congo Basin 0 22 750; Siberia 62 92 1200; Siberia 64 122 1200; the Russian Far East 65 158 800
the Great Plains 41 -101 650; the Rocky Mountains 45 -112 480; northern Canada 58 -102 900; the Canadian Arctic 72 -95 750; Québec 54 -72 600; Alaska 65 -153 780
Greenland 73 -41 850; Patagonia -46 -70 600; the Pampas -36 -63 420; the Pantanal -18 -57 280; northeastern Brazil -8 -41 520; the Brazilian Highlands -16 -47 620
the Andes -17 -69 500; the Himalaya 28.5 84 330; Tibet 33 88 720; India 18 77 680; the Ganges Plain 26.5 82 380; southern China 26 111 550; northern China 37 113 480
Manchuria 46 126 520; the Kazakh Steppe 49 67 850; the Karakum 39 60 380; Iran 33 56 480; Anatolia 39 34 380; the Alps 46.6 10.5 230; Scandinavia 65 17 520
Finland 63.5 26.5 330; European Russia 56 42 800; Ukraine 49 32 380; Central Europe 51 14 430; France 47 2.5 360; Iberia 40 -4 380; the British Isles 54 -3 380; Italy 43 12 260
the Balkans 43 21 300; the Outback -25 134 850; Western Australia -26 121 700; Queensland -23 144.5 480; New South Wales -32 146.5 420; Victoria -37 144.5 230; the South Island -44 170.5 330
the North Island -39 176 280; New Guinea -5.5 141 560; Borneo 0.5 114 430; Sumatra -0.5 102 430; Java -7.3 110 330; Sulawesi -2 121 300; the Philippines 12 122.5 480; Japan 37 138.5 430
Korea 37.5 128 260; Indochina 15 105 480; Myanmar 21 96 380; Madagascar -19 46.5 480; East Africa -3 35 560; the Horn of Africa 7 45 560; the Ethiopian Highlands 9.5 39 360
the Sahel 14 2 750; the Sahel 14 20 750; West Africa 8 -6 600; Angola -12 18 480; Zambia -14 28 430; South Africa -30 24 520; Mozambique -17 37 380; the Atlas Mountains 33 -2 420
the Eastern United States 38 -82 620; Texas 31 -99 430; the Great Basin 39.5 -116.5 380; Mexico 23 -102 520; Central America 14 -87 380; Colombia 4 -73 380; Venezuela 7 -65 400
Antarctica -85 0 1000; Antarctica -78 60 1200; Antarctica -76 120 1300; Antarctica -78 -100 1100; Antarctica -74 0 900; the Antarctic Peninsula -69 -65 550
the North Pacific 38 -165 2400; the North Pacific 32 -140 1700; the Pacific 8 -160 2400; the Pacific 5 -125 2200; the Pacific -10 -100 1800; the South Pacific -32 -105 2300; the South Pacific -30 -140 2400
the South Pacific -38 -168 1700; the western Pacific 18 152 1600; the Coral Sea -17 155 700; the Tasman Sea -38 161 850; the Southern Ocean -58 0 1700; the Southern Ocean -56 40 1600
the Southern Ocean -55 90 1600; the Southern Ocean -54 130 1500; the Southern Ocean -58 170 1500; the Southern Ocean -60 -150 1700; the Southern Ocean -60 -105 1500
the Indian Ocean -25 80 2400; the Indian Ocean -8 85 1900; the Indian Ocean -33 60 1700; the Indian Ocean -25 103 1200; the Arabian Sea 14 64 950; the Bay of Bengal 14 88 750; the South China Sea 13 114 750
the East China Sea 29 125 420; the Sea of Japan 40 135 430; the Sea of Okhotsk 54 150 650; the Bering Sea 58 -178 750; the Arctic Ocean 84 -150 1100; the Arctic Ocean 84 100 1100
the Barents Sea 74 38 650; the Kara Sea 75 72 520; the Norwegian Sea 68 2 560; the North Sea 56.3 3 330; the Baltic Sea 57.5 19 300; the Mediterranean 35 18 560; the Mediterranean 38.7 5 380
the Mediterranean 34 28 430; the Black Sea 43.3 34 420; the Caspian Sea 41.5 51 360; the Red Sea 20 38.5 380; the Persian Gulf 27 51.5 280; the North Atlantic 45 -38 1700; the North Atlantic 30 -50 1700
the Atlantic 10 -35 1700; the South Atlantic -22 -14 2000; the South Atlantic -40 -22 1900; the Gulf of Guinea 1 3 650; the Caribbean 15 -75 750; the Gulf of Mexico 25 -90 600; Hudson Bay 60 -86 480
the Labrador Sea 58 -53 560; the Gulf of Alaska 56 -146 650; the Great Australian Bight -35 130 700; Bass Strait -39.8 145.5 190; the Timor Sea -11 127 330; the Java Sea -5 111 360
the Philippine Sea 18 131 800; Baffin Bay 73 -66 380; Drake Passage -59 -64 430; the Mozambique Channel -18 41 380`;

const read = (text) => text.split(/[;\n]/).map((line) => {
  const [, name, lat, lon, reach] = line.trim().match(/^(.+?) (-?[\d.]+) (-?[\d.]+)(?: ([\d.]+))?$/);
  return { name, dir: latLonToDirection(Number(lat), Number(lon)), reach: Number(reach ?? 0) };
});
let lists = null;

/** What's at a place, seen from some km away. From further off, less exactness will do. */
export function nameOf(dir, away) {
  lists ??= [read(LANDMARKS), read(CITIES), read(REGIONS)];
  const [landmarks, cities, regions] = lists;
  const nearest = (list, reach) => {
    let best = null;
    let least = 1;
    for (const entry of list) {
      const off = (entry.dir.angleTo(dir) * R) / reach(entry);
      if (off < least) { least = off; best = entry; }
    }
    return best;
  };
  const near = Math.min(35 + away * 0.018, 210);
  const found = nearest(landmarks, (e) => Math.max(e.reach, near * 0.3)) ?? nearest(cities, () => near) ?? nearest(regions, (e) => e.reach * 1.7);
  return found?.name ?? null;
}
