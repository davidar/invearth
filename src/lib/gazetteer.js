import { EARTH_RADIUS as R, latLonToDirection } from './geo.js';

/** Names for things, so that you can tell what you're looking at on the far side of the world */

const CITIES = `Melbourne -37.8 145; Sydney -33.9 151.2; Brisbane -27.5 153; Adelaide -34.9 138.6; Perth -32 115.9; Hobart -42.9 147.3
Darwin -12.5 130.8; Alice Springs -23.7 133.9; Cairns -16.9 145.8; Canberra -35.3 149.1; Townsville -19.3 146.8; Kalgoorlie -30.7 121.5; Broome -18 122.2
Broken Hill -32 141.5; Auckland -36.9 174.8; Wellington -41.3 174.8; Christchurch -43.5 172.6; Dunedin -45.9 170.5; Port Moresby -9.4 147.2; Nouméa -22.3 166.4
Honolulu 21.3 -157.9; Tokyo 35.7 139.7; Osaka 34.7 135.5; Sapporo 43.1 141.4; Fukuoka 33.6 130.4; Nagoya 35.2 136.9; Sendai 38.3 140.9; Hiroshima 34.4 132.5
Seoul 37.6 127; Busan 35.2 129.1; Pyongyang 39 125.8; Beijing 39.9 116.4; Shanghai 31.2 121.5; Guangzhou 23.1 113.3; Hong Kong 22.3 114.2; Chengdu 30.7 104.1
Chongqing 29.6 106.6; Wuhan 30.6 114.3; Xi’an 34.3 108.9; Harbin 45.8 126.5; Shenyang 41.8 123.4; Qingdao 36.1 120.4; Nanjing 32.1 118.8; Zhengzhou 34.7 113.6
Changsha 28.2 113; Xiamen 24.5 118.1; Nanning 22.8 108.3; Lanzhou 36.1 103.8; Hohhot 40.8 111.7; Kashgar 39.5 76; Ürümqi 43.8 87.6; Lhasa 29.7 91.1; Kunming 25 102.7
Taipei 25 121.5; Ulaanbaatar 47.9 106.9; Vladivostok 43.1 131.9; Manila 14.6 121; Cebu 10.3 123.9; Davao 7.1 125.6; Hanoi 21 105.8; Da Nang 16.1 108.2
Ho Chi Minh City 10.8 106.7; Phnom Penh 11.6 104.9; Bangkok 13.8 100.5; Chiang Mai 18.8 99; Vientiane 18 102.6; Yangon 16.8 96.2; Mandalay 22 96.1
Kuala Lumpur 3.1 101.7; Singapore 1.35 103.8; Kuching 1.55 110.3; Jakarta -6.2 106.8; Surabaya -7.3 112.7; Denpasar -8.65 115.2; Makassar -5.1 119.4; Manado 1.5 124.8
Medan 3.6 98.7; Padang -0.95 100.4; Palembang -3 104.8; Balikpapan -1.3 116.8; Jayapura -2.5 140.7; Dili -8.6 125.6; Delhi 28.6 77.2; Mumbai 19.1 72.9
Kolkata 22.6 88.4; Chennai 13.1 80.3; Bengaluru 13 77.6; Hyderabad 17.4 78.5; Ahmedabad 23 72.6; Jaipur 26.9 75.8; Nagpur 21.1 79.1; Varanasi 25.3 83
Kochi 10 76.3; Visakhapatnam 17.7 83.3; Dhaka 23.8 90.4; Chittagong 22.3 91.8; Karachi 24.9 67; Lahore 31.5 74.3; Islamabad 33.7 73.1; Quetta 30.2 67; Kabul 34.5 69.2
Kandahar 31.6 65.7; Kathmandu 27.7 85.3; Colombo 6.9 79.9; Malé 4.2 73.5; Tashkent 41.3 69.2; Samarkand 39.7 67; Almaty 43.2 76.9; Astana 51.2 71.4; Ashgabat 37.9 58.4
Baku 40.4 49.9; Tbilisi 41.7 44.8; Yerevan 40.2 44.5; Moscow 55.8 37.6; Saint Petersburg 59.9 30.3; Nizhny Novgorod 56.3 44; Kazan 55.8 49.1; Samara 53.2 50.1
Yekaterinburg 56.8 60.6; Omsk 55 73.4; Novosibirsk 55 82.9; Krasnoyarsk 56 92.9; Irkutsk 52.3 104.3; Khabarovsk 48.5 135.1; Yakutsk 62 129.7; Murmansk 69 33.1
Arkhangelsk 64.5 40.5; Norilsk 69.3 88.2; Magadan 59.6 150.8; Petropavlovsk-Kamchatsky 53 158.6; Volgograd 48.7 44.5; Rostov-on-Don 47.2 39.7; Sochi 43.6 39.7
Tehran 35.7 51.4; Isfahan 32.7 51.7; Shiraz 29.6 52.5; Mashhad 36.3 59.6; Tabriz 38.1 46.3; Baghdad 33.3 44.4; Basra 30.5 47.8; Mosul 36.3 43.1; Riyadh 24.7 46.7
Mecca 21.4 39.8; Medina 24.5 39.6; Kuwait City 29.4 48; Doha 25.3 51.5; Dubai 25.2 55.3; Muscat 23.6 58.4; Sana’a 15.4 44.2; Aden 12.8 45; Damascus 33.5 36.3
Aleppo 36.2 37.2; Beirut 33.9 35.5; Amman 32 35.9; Jerusalem 31.8 35.2; Tel Aviv 32.1 34.8; Istanbul 41 29; Ankara 39.9 32.9; Izmir 38.4 27.1; Antalya 36.9 30.7
Trabzon 41 39.7; Cairo 30 31.2; Alexandria 31.2 29.9; Luxor 25.7 32.6; Aswan 24.1 32.9; Khartoum 15.6 32.5; Port Sudan 19.6 37.2; Juba 4.9 31.6; Addis Ababa 9 38.7
Asmara 15.3 38.9; Djibouti 11.6 43.1; Mogadishu 2 45.3; Nairobi -1.3 36.8; Mombasa -4 39.7; Kampala 0.3 32.6; Kigali -2 30.1; Dar es Salaam -6.8 39.3; Lusaka -15.4 28.3
Harare -17.8 31; Bulawayo -20.2 28.6; Lilongwe -14 33.8; Beira -19.8 34.9; Maputo -26 32.6; Antananarivo -18.9 47.5; Johannesburg -26.2 28; Bloemfontein -29.1 26.2
Cape Town -33.9 18.4; Durban -29.9 31; Gaborone -24.7 25.9; Windhoek -22.6 17.1; Luanda -8.8 13.2; Kinshasa -4.3 15.3; Kisangani 0.5 25.2; Lubumbashi -11.7 27.5
Libreville 0.4 9.5; Yaoundé 3.9 11.5; Bangui 4.4 18.6; N’Djamena 12.1 15; Lagos 6.5 3.4; Abuja 9.1 7.5; Kano 12 8.5; Accra 5.6 -0.2; Abidjan 5.3 -4; Monrovia 6.3 -10.8
Freetown 8.5 -13.2; Conakry 9.5 -13.7; Dakar 14.7 -17.4; Bamako 12.7 -8; Timbuktu 16.8 -3; Ouagadougou 12.4 -1.5; Niamey 13.5 2.1; Agadez 17 8; Tamanrasset 22.8 5.5
Nouakchott 18.1 -16; Casablanca 33.6 -7.6; Marrakesh 31.6 -8; Fez 34 -5; Oran 35.7 -0.6; Algiers 36.8 3.1; Tunis 36.8 10.2; Tripoli 32.9 13.2; Benghazi 32.1 20.1
London 51.5 -0.1; Birmingham 52.5 -1.9; Manchester 53.5 -2.2; Edinburgh 56 -3.2; Belfast 54.6 -5.9; Dublin 53.3 -6.3; Cork 51.9 -8.5; Reykjavík 64.1 -21.9; Paris 48.9 2.4
Lyon 45.8 4.8; Marseille 43.3 5.4; Toulouse 43.6 1.4; Bordeaux 44.8 -0.6; Brest 48.4 -4.5; Strasbourg 48.6 7.8; Madrid 40.4 -3.7; Barcelona 41.4 2.2; Zaragoza 41.7 -0.9
Valencia 39.5 -0.4; Seville 37.4 -6; Bilbao 43.3 -2.9; Lisbon 38.7 -9.1; Porto 41.1 -8.6; Brussels 50.9 4.4; Amsterdam 52.4 4.9; Cologne 50.9 7; Hamburg 53.6 10
Berlin 52.5 13.4; Leipzig 51.3 12.4; Frankfurt 50.1 8.7; Munich 48.1 11.6; Zürich 47.4 8.5; Geneva 46.2 6.1; Turin 45.1 7.7; Milan 45.5 9.2; Venice 45.4 12.3
Florence 43.8 11.3; Rome 41.9 12.5; Naples 40.9 14.3; Bari 41.1 16.9; Palermo 38.1 13.4; Cagliari 39.2 9.1; Vienna 48.2 16.4; Prague 50.1 14.4; Warsaw 52.2 21
Kraków 50.1 19.9; Budapest 47.5 19; Belgrade 44.8 20.5; Zagreb 45.8 16; Split 43.5 16.4; Sarajevo 43.9 18.4; Tirana 41.3 19.8; Thessaloniki 40.6 22.9; Bucharest 44.4 26.1
Sofia 42.7 23.3; Athens 38 23.7; Heraklion 35.3 25.1; Nicosia 35.2 33.4; Valletta 35.9 14.5; Kyiv 50.5 30.5; Odesa 46.5 30.7; Kharkiv 50 36.2; Lviv 49.8 24; Minsk 53.9 27.6
Vilnius 54.7 25.3; Riga 57 24.1; Tallinn 59.4 24.8; Helsinki 60.2 24.9; Oulu 65 25.5; Stockholm 59.3 18.1; Gothenburg 57.7 12; Kiruna 67.9 20.2; Oslo 59.9 10.8
Bergen 60.4 5.3; Trondheim 63.4 10.4; Tromsø 69.7 19; Copenhagen 55.7 12.6; Longyearbyen 78.2 15.6; New York 40.7 -74; Boston 42.4 -71.1; Philadelphia 40 -75.2
Washington 38.9 -77; Pittsburgh 40.4 -80; Charlotte 35.2 -80.8; Atlanta 33.7 -84.4; Miami 25.8 -80.2; Tampa 28 -82.5; New Orleans 30 -90.1; Memphis 35.1 -90
Houston 29.8 -95.4; Dallas 32.8 -96.8; San Antonio 29.4 -98.5; El Paso 31.8 -106.5; Albuquerque 35.1 -106.7; Kansas City 39.1 -94.6; Oklahoma City 35.5 -97.5
Chicago 41.9 -87.6; Detroit 42.3 -83; Minneapolis 45 -93.3; St. Louis 38.6 -90.2; Denver 39.7 -105; Salt Lake City 40.8 -111.9; Phoenix 33.4 -112.1; Las Vegas 36.2 -115.1
San Diego 32.7 -117.2; Los Angeles 34.1 -118.2; San Francisco 37.8 -122.4; Portland 45.5 -122.7; Seattle 47.6 -122.3; Vancouver 49.3 -123.1; Calgary 51 -114.1
Edmonton 53.5 -113.5; Winnipeg 49.9 -97.1; Toronto 43.7 -79.4; Ottawa 45.4 -75.7; Montréal 45.5 -73.6; Québec 46.8 -71.2; Halifax 44.6 -63.6; St. John’s 47.6 -52.7
Yellowknife 62.5 -114.4; Whitehorse 60.7 -135.1; Iqaluit 63.8 -68.5; Anchorage 61.2 -149.9; Fairbanks 64.8 -147.7; Juneau 58.3 -134.4; Nuuk 64.2 -51.7
Mexico City 19.4 -99.1; Guadalajara 20.7 -103.3; Monterrey 25.7 -100.3; Hermosillo 29.1 -111; Chihuahua 28.6 -106.1; Oaxaca 17.1 -96.7; Mérida 21 -89.6
Havana 23.1 -82.4; Santiago de Cuba 20 -75.8; Kingston 18 -76.8; Port-au-Prince 18.5 -72.3; Santo Domingo 18.5 -69.9; San Juan 18.5 -66.1; Guatemala City 14.6 -90.5
Managua 12.1 -86.3; San José 9.9 -84.1; Panama City 9 -79.5; Bogotá 4.7 -74.1; Medellín 6.3 -75.6; Cali 3.4 -76.5; Cartagena 10.4 -75.5; Caracas 10.5 -66.9
Maracaibo 10.6 -71.6; Georgetown 6.8 -58.2; Cayenne 4.9 -52.3; Quito -0.2 -78.5; Guayaquil -2.2 -79.9; Lima -12 -77; Cusco -13.5 -72; Arequipa -16.4 -71.5; Iquitos -3.7 -73.3
La Paz -16.5 -68.1; Santa Cruz -17.8 -63.2; Manaus -3.1 -60; Belém -1.5 -48.5; São Luís -2.5 -44.3; Fortaleza -3.7 -38.5; Recife -8.1 -34.9; Salvador -13 -38.5
Brasília -15.8 -47.9; Cuiabá -15.6 -56.1; Belo Horizonte -19.9 -43.9; Rio de Janeiro -22.9 -43.2; São Paulo -23.5 -46.6; Curitiba -25.4 -49.3; Porto Alegre -30 -51.2
Asunción -25.3 -57.6; Montevideo -34.9 -56.2; Buenos Aires -34.6 -58.4; Córdoba -31.4 -64.2; Mendoza -32.9 -68.8; Salta -24.8 -65.4; Bahía Blanca -38.7 -62.3
Santiago -33.4 -70.7; Antofagasta -23.7 -70.4; Concepción -36.8 -73; Puerto Montt -41.5 -72.9; Punta Arenas -53.2 -70.9; Ushuaia -54.8 -68.3; Stanley -51.7 -57.9`;

// Single things, with how far off they still count, in km
const LANDMARKS = `Cape Otway Lighthouse -38.8568 143.5119 25; Ponta do Albernaz 39.52 -31.2358 25; Mount Everest 27.99 86.92 45; K2 35.88 76.51 45; Kilimanjaro -3.07 37.36 45
Mont Blanc 45.83 6.86 30; the Matterhorn 45.976 7.658 20; Mount Fuji 35.36 138.73 30; Aconcagua -32.65 -70.01 45; Denali 63.07 -151 60; the Grand Canyon 36.1 -112.1 60; the Grand Canyon 36.2 -113.1 45
Yosemite 37.75 -119.6 40; Uluru -25.34 131.04 60; Victoria Falls -17.92 25.86 50; Machu Picchu -13.16 -72.55 25; Fitz Roy -49.27 -73.04 40; Lake Baikal 53.5 108.1 230
Lake Victoria -1 33 170; Lake Tanganyika -6 29.6 150; Lake Superior 47.7 -87.5 210; Lake Michigan 43.8 -87 130; Lake Chad 13.2 14 90; Lake Eyre -28.6 137.4 110
the Dead Sea 31.5 35.5 45; the Qattara Depression 29.5 27.3 140; the Danakil Desert 14 40.4 90; the Turpan Depression 42.7 89.3 80; Death Valley 36.3 -116.9 60
the Chott el Djerid 33.8 7.6 130; the Nile Delta 30.9 31.1 100; the Nile 28.2 30.8 100; the Nile 26.6 32 100; the Great Barrier Reef -18.3 147.7 200
the Great Barrier Reef -21.5 151.5 180; the mouth of the Amazon 0.3 -50 200; Cape Horn -56 -67.3 90; the Cape of Good Hope -34.36 18.47 15; the Strait of Gibraltar 36 -5.6 60
the Suez Canal 30.5 32.3 60; the Bering Strait 65.8 -169 130; Iceland 64.9 -18.6 260; Corsica 42.1 9.1 90; Sardinia 40.1 9 110; Sicily 37.5 14.2 130; Crete 35.2 24.9 120
Cyprus 35 33.2 100; the Balearic Islands 39.5 3 130; Tasmania -42 146.6 170; Sri Lanka 7.6 80.7 190; Hainan 19.2 109.8 130; Taiwan 23.7 121 170; Jeju 33.4 126.5 50
Okinawa 26.5 128 130; the Canary Islands 28.3 -16 240; the Faroe Islands 62 -6.9 110; Shetland 60.4 -1.3 100; Svalbard 78.8 18 280; Franz Josef Land 80.7 55 230
the Bahamas 24.2 -76.5 240; the Lesser Antilles 14.5 -61.2 250; Jamaica 18.1 -77.3 110; Samoa -13.7 -172 160; Tonga -20 -175 190; Fiji -17.8 178.5 220; Vanuatu -16.8 168 260
New Caledonia -21.3 165.4 200; the Solomon Islands -8.8 159.7 290; Palau 7.4 134.5 130; Norfolk Island -29 168 100; Lord Howe Island -31.5 159.1 100; the Maldives 3.5 73.2 300
the Comoros -12.1 43.9 150; the Andaman Islands 12.3 92.8 200; Socotra 12.5 53.9 120; Zanzibar -6.2 39.3 50; Bali -8.4 115.2 60; the North Pole 90 0 300
the South Pole -90 0 300`;

// Out in the ocean there's nothing else to go by, so these count from further off
const ISLANDS = `the Azores 38.8 -29 280; Madeira 32.75 -17 120; Cape Verde 16 -24 230; Bermuda 32.3 -64.8 120; Jan Mayen 71 -8.4 120; Saint Helena -16 -5.7 120; Ascension Island -7.9 -14.4 120
Tristan da Cunha -37.1 -12.3 150; Bouvet Island -54.4 3.4 130; South Georgia -54.4 -36.7 150; the Galápagos -0.6 -90.8 160; Hawai‘i 20.3 -156.3 230; Midway 28.2 -177.4 130
Easter Island -27.1 -109.4 120; Pitcairn Island -25.1 -130.1 130; Robinson Crusoe Island -33.6 -78.8 130; Tahiti -17.6 -149.4 130; the Marquesas Islands -9.3 -140 170
the Tuamotu Islands -17 -143 300; the Cook Islands -20.5 -159.5 210; Kiribati 1.5 173 180; the Marshall Islands 8.5 169.5 270; Micronesia 7.3 151.8 200; Guam 13.4 144.8 130
the Chatham Islands -44 -176.5 130; Macquarie Island -54.6 158.9 120; the Seychelles -4.7 55.5 180; Mauritius -20.3 57.6 90; Réunion -21.1 55.5 90
the Chagos Islands -6.5 72 150; Christmas Island -10.5 105.6 110; the Cocos Islands -12.2 96.8 120; Kerguelen -49.3 69.5 170; the Crozet Islands -46.4 51.8 140`;

// Broad stretches of land and of sea, with their rough size in km
const LANDS = `England 52.5 -1.2 200; Wales 52.3 -3.8 80; Scotland 57 -4.3 170; Ireland 53.3 -7.9 170; France 47 2 330; France 44.5 3 230; Spain 40.3 -3.4 380; Portugal 39.7 -8.2 130
the Alps 46.6 9.8 190; Italy 43.3 12 200; Italy 40.3 16 150; Germany 51.2 10 260; the Low Countries 51.9 5 140; Denmark 56 9.7 140; Norway 61.3 8.5 230; Norway 66 13.5 160
Sweden 60.2 15.5 230; Sweden 64.5 17.3 190; Lapland 68.3 23 250; Finland 63 26.5 260; the Baltic States 57 24.8 210; Poland 52.2 19.3 260; Bohemia 49.8 15 150; the Carpathians 47.8 24.5 190
Hungary 47 19.3 150; Romania 45.5 25.5 210; the Balkans 43 21 230; Greece 39.2 22 180; Belarus 53.5 28 210; Ukraine 49 31.5 360; Crimea 45.2 34.3 90; Russia 56 38 560; Russia 63 43 480
the Ural Mountains 61 59.5 260; the Ural Mountains 55 58.5 220; the Caucasus 42.7 44.5 240; Turkey 39 32 360; Turkey 39 39.5 260; the Syrian Desert 33.3 39 230; Mesopotamia 32.8 44.5 230
the Arabian Desert 25 44 480; the Empty Quarter 20 50 400; the Hejaz 23 39.5 230; Yemen 15.3 46 250; Oman 21.3 57 220; Iran 34 53 430; Iran 30 57 330; Afghanistan 33.8 66 310
Pakistan 28.5 67.5 300; the Hindu Kush 35.8 71 150; the Karakoram 35.7 76.3 170; the Pamirs 38.5 73 170; the Karakum Desert 39.5 59.5 290; the Kyzylkum Desert 42.7 64 230
the Kazakh Steppe 48.5 60 480; the Kazakh Steppe 48.5 71 480; the Tian Shan 42 78.5 300; the Altai Mountains 49 88.5 260; the Taklamakan Desert 39 83 380; Tibet 32.5 86 480; Tibet 33 95 380
the Himalayas 28.7 83.5 200; the Himalayas 28 91.5 200; the Himalayas 32 77.5 180; the Ganges Plain 26.5 81.5 300; the Thar Desert 27 71.5 230; India 22 78 420; India 16 77 380; India 11.3 77.8 230
Bangladesh 24 90 170; Assam 26.5 94 170; Myanmar 20.5 96.3 390; Thailand 16 101.5 290; Laos 19 103.2 180; Vietnam 13.8 108.3 220; Vietnam 21.5 105 180; Cambodia 12.7 105 160
the Malay Peninsula 5.5 102 240; Sumatra 2.5 99.5 300; Sumatra -2.5 103 300; Java -7.3 110 330; the Lesser Sunda Islands -8.7 119.5 240; Timor -9.2 125 160; Borneo 0.5 114 420; Sulawesi -2 121 290
the Moluccas -2.5 128.3 240; the Philippines 15 121 300; the Philippines 9.5 123.8 300; New Guinea -4.5 138 430; New Guinea -7 145 400; New Britain -5.5 151 190; Yunnan 24.8 101.5 230; Sichuan 30.8 102.5 260
southern China 26 110 380; southern China 27.5 117 330; northern China 36.5 111 330; northern China 36 116.5 280; the Gobi Desert 42.5 106 430; the Gobi Desert 41 97 300; Mongolia 47.5 103 480
Manchuria 46 126 430; Korea 37.7 127.8 260; Japan 36.3 138.5 330; Japan 33.5 132 230; Hokkaido 43.3 142.8 190; Siberia 60 78 650; Siberia 62 95 700; Siberia 64 118 700; Siberia 55 112 480
the Taymyr Peninsula 74 100 380; Novaya Zemlya 74 57 220; the Russian Far East 65 150 620; the Russian Far East 52 133 430; Sakhalin 50.5 143 230; Kamchatka 56.5 160 330; Chukotka 67 178 400
the Atlas Mountains 32 -5 230; the Atlas Mountains 35 2 260; the Sahara 25.5 -9 480; the Sahara 27 2 480; the Sahara 21 -2 430; the Sahara 22 9 480; the Sahara 27 13 430; the Sahara 27 21 430
the Sahara 21 18 430; the Sahara 26 28 380; the Sahara 20 28 350; the Sahel 14.7 -9 330; the Sahel 14.5 -1 330; the Sahel 14.3 7 330; the Sahel 13.7 15.5 330; the Sahel 13 23 330; Sudan 13.5 30 330
Senegal 14.3 -14.8 170; West Africa 8.5 -9.5 330; West Africa 8.3 -1.5 330; Nigeria 9 7.5 330; Cameroon 5.7 12.7 260; Gabon -1 12 220; the Congo Basin 1 22 530; the Congo Basin -4.5 22 480
South Sudan 7.5 30 290; the Ethiopian Highlands 9.5 38.8 340; the Horn of Africa 7.5 46.5 400; Uganda 1.5 32.5 190; Kenya 0.5 37.8 300; Tanzania -6.3 34.8 350; Angola -12.5 17.5 430
Zambia -14 27.5 380; Malawi -13.5 34 160; Mozambique -14.5 38.5 230; Mozambique -18.5 35 230; Mozambique -23.5 33.8 150; Zimbabwe -19 29.7 230; the Namib Desert -18.5 13 180
the Namib Desert -23 15 180; the Namib Desert -26.7 15.8 150; the Kalahari Desert -23.5 21.5 390; South Africa -31 22.5 400; South Africa -27 28.5 330; Madagascar -19 46.7 420; Madagascar -14.5 49 230
Greenland 64 -46 420; Greenland 73 -40 750; Greenland 80 -40 650; Alaska 66 -153 560; Alaska 60 -157 330; the Aleutian Islands 53 -169 480; the Yukon 64 -136 320; British Columbia 54.7 -124.5 400
the Rocky Mountains 51.5 -116.5 230; the Rocky Mountains 45 -111 330; the Rocky Mountains 39 -106.5 230; the Canadian Prairies 52.5 -106 420; the Northwest Territories 64.5 -119 460
the Canadian Arctic 66 -98 500; the Canadian Arctic 72 -100 560; Baffin Island 69 -72 420; Ellesmere Island 80 -79 330; Ontario 50.5 -86.5 400; Québec 53 -74 520; Labrador 54.3 -62.5 280
Newfoundland 48.7 -56 190; Nova Scotia 45.3 -63.3 170; New England 44.3 -71 190; the Pacific Northwest 45.3 -120.7 260; California 37.3 -120.2 270; the Mojave Desert 35 -116.3 160
the Great Basin 40.3 -116.8 280; the Colorado Plateau 37 -110.3 230; the Sonoran Desert 31.5 -112 220; the Great Plains 45.5 -101 400; the Great Plains 39 -99.8 330; the Midwest 41.3 -89.5 380
Texas 31.3 -99.3 370; the American South 33.2 -88.3 370; the Appalachians 37.8 -80.5 260; Florida 28 -81.7 210; Mexico 28.5 -106.5 330; Mexico 23.5 -102.5 330; Mexico 18.3 -98.5 330
Baja California 27.5 -113.3 260; Baja California 24.5 -111.3 160; the Yucatán 19.8 -89 220; Central America 14.6 -87.8 270; Central America 10.7 -84.3 230; Cuba 21.8 -79 340; Hispaniola 18.9 -71 220
Puerto Rico 18.2 -66.4 90; Colombia 4 -72.5 380; Venezuela 7.5 -65.5 390; the Guianas 4.5 -57 370; Ecuador -1.5 -78.3 210; Peru -8.5 -76 400; the Andes -14 -72.3 230; the Altiplano -18.5 -67.8 230
the Atacama Desert -24 -69.3 260; Bolivia -15.8 -63.5 300; the Amazon -3 -65 560; the Amazon -5 -56 500; the Amazon -9 -66 400; Mato Grosso -13 -55 350; the Pantanal -18.3 -57 200
the Brazilian Highlands -16.5 -46 430; northeastern Brazil -8 -40.5 400; southern Brazil -26.5 -51.5 310; Paraguay -23 -58.3 230; the Gran Chaco -25.5 -61 300; Uruguay -32.8 -56 150
the Pampas -34.5 -62 410; the Andes -30.5 -69.8 230; Chile -37.5 -72.3 190; Patagonia -42.5 -69 380; Patagonia -48 -70 380; Tierra del Fuego -54 -69 190
the Outback -24 133.5 680; the Outback -29 139.5 380; Western Australia -26 119.5 560; the Kimberley -16.7 126.3 300; Arnhem Land -13.3 134 260; Cape York -14 143 260; Queensland -22.5 146 420
the Nullarbor Plain -30.7 128.5 300; South Australia -33 136.5 240; New South Wales -32 147 390; Victoria -37 144.7 220; New Zealand -44 170.5 330; New Zealand -39 175.8 300`;

const SEAS = `the North Atlantic 50 -33 1500; the North Atlantic 38 -45 1400; the North Atlantic 38 -18 900; the Sargasso Sea 28 -62 900; the Atlantic 18 -38 1300; the Atlantic 3 -28 1100; the Atlantic 3 -14 700; the Atlantic 32 -76 420
the South Atlantic -12 -18 1400; the South Atlantic -30 -8 1500; the South Atlantic -30 -32 1300; the South Atlantic -44 -30 1100; the South Atlantic -42 -57 700; the South Atlantic -50.5 -63.5 400; the South Atlantic -42 8 900; the Gulf of Guinea 1 3 650; the Norwegian Sea 67.5 3 520
the Greenland Sea 76 -6 460; the Denmark Strait 66.5 -28 260; the North Sea 56.3 3 310; the Baltic Sea 56.5 18.8 260; the White Sea 66 38 170; the Gulf of Bothnia 62.3 19.5 210; the English Channel 50.1 -1.5 180
the Irish Sea 53.8 -5 120; the Bay of Biscay 45.3 -4.8 300; the Mediterranean 38.5 5 380; the Mediterranean 34.5 18 480; the Mediterranean 34 29 420; the Adriatic 43 15.3 220; the Aegean 38.3 25 190
the Black Sea 43.3 34 400; the Caspian Sea 41.5 51 360; the Aral Sea 45 59.5 130; the Red Sea 20 38.5 400; the Red Sea 27 34.7 220; the Persian Gulf 27 51.5 280; the Gulf of Aden 12.5 48 280
the Arabian Sea 14 64 850; the Bay of Bengal 14 88 700; the Andaman Sea 10.5 95.8 330; the Strait of Malacca 4 100 210; the Mozambique Channel -18 41 420; the Indian Ocean -8 55 1100; the Indian Ocean -6 82 1500
the Indian Ocean -28 58 1400; the Indian Ocean -28 82 1500; the Indian Ocean -22 103 1100; the Indian Ocean -13 111 650; the Indian Ocean -40 40 1000; the Indian Ocean -38 103 900; the South China Sea 13 114 700; the South China Sea 2 106 330; the Gulf of Thailand 9.5 101.8 290; the Gulf of Tonkin 19.7 107.7 180
the Java Sea -5 111 330; the Makassar Strait -2 118 260; the Flores Sea -7 120 270; the Celebes Sea 3.3 122 300; the Sulu Sea 8.5 120 230; the Banda Sea -5.7 127.5 330; the Timor Sea -11.3 126.5 330; the Arafura Sea -9.8 134.5 320; the Arafura Sea -9 138.8 240; the Yellow Sea 36 123 290
the East China Sea 29 125 390; the Sea of Japan 40 135 420; the Sea of Okhotsk 54 150 620; the Sea of Okhotsk 60.5 160 330; the Philippine Sea 18 131 800; the Bering Sea 58 -178 720; the Bering Sea 58.5 167 380; the Gulf of Alaska 57 -146 560
the North Pacific 42 165 1300; the North Pacific 44 -170 1400; the North Pacific 42 -143 1300; the North Pacific 27 -132 1100; the western Pacific 24 150 1000; the western Pacific 5 148 1300
the Pacific 22 -177 1200; the Pacific 8 -172 1500; the Pacific 12 -145 1500; the Pacific 8 -120 1500; the Pacific 6 -97 1000; the Pacific 4 -82.5 500; the Pacific -10 -150 1300; the Pacific -8 -100 1500
the South Pacific -22 -122 1500; the South Pacific -26 -90 1300; the South Pacific -35 -150 1600; the South Pacific -42 -110 1500; the South Pacific -40 -85 1000; the South Pacific -30 -172 900; the South Pacific -45.5 177 600
the Coral Sea -16.5 154 700; the Coral Sea -12 147.5 450; the Torres Strait -10.3 142.3 130; the Gulf of Papua -8.7 144.8 170; the Bismarck Sea -4 148.3 260; the Tasman Sea -38 161 800; the Gulf of Carpentaria -14 139 290; the Great Australian Bight -35 130 650; Bass Strait -39.8 145.3 200; the Gulf of California 27.3 -111.3 330
the Gulf of Mexico 25 -90 600; the Straits of Florida 24.2 -81.3 150; the Caribbean 15 -75 730; Hudson Bay 59.5 -86 480; the Hudson Strait 62 -70.5 270; the Gulf of Saint Lawrence 48 -62 210; the Labrador Sea 57.5 -53 520; the Davis Strait 66.5 -57.5 230
Baffin Bay 73 -66 380; the Arctic Ocean 85 -150 900; the Arctic Ocean 85 100 900; the Arctic Ocean 85 -20 500; the Barents Sea 74 38 620; the Kara Sea 75.5 75 460; the Laptev Sea 76 126 420
the East Siberian Sea 73 161 460; the Chukchi Sea 70 -170 400; the Beaufort Sea 72.5 -139 430; Drake Passage -59 -64 420; the Scotia Sea -57 -45 560; the Weddell Sea -71 -42 600
the Ross Sea -74 -176 500; the Amundsen Sea -71.5 -113 420; the Bellingshausen Sea -69.5 -86 380; the Southern Ocean -59 -5 1100; the Southern Ocean -60 35 1100; the Southern Ocean -59 75 1100
the Southern Ocean -57 110 1200; the Southern Ocean -55 145 1000; the Southern Ocean -60 175 1000; the Southern Ocean -59 -145 1200; the Southern Ocean -60 -100 1000`;

// There are no heights for this, so it's told apart from the sea by shape alone
const ICE = `Antarctica -83 30 900; Antarctica -76 45 900; Antarctica -75 75 800; Antarctica -74 110 900; Antarctica -73 140 700; Antarctica -78 0 700; Antarctica -84 -140 700; Antarctica -80 -95 700
the Antarctic Peninsula -69.5 -65 300; the Ross Ice Shelf -81.5 -178 330; the Ronne Ice Shelf -78.5 -62 330`;

const read = (text) => text.split(/[;\n]/).map((line) => {
  const [, name, lat, lon, reach] = line.trim().match(/^(.+?) (-?[\d.]+) (-?[\d.]+)(?: ([\d.]+))?$/);
  return { name, dir: latLonToDirection(Number(lat), Number(lon)), reach: Number(reach ?? 0) };
});
let lists = null;

/**
 * What's at a place, seen from some km away. From further off, less exactness
 * will do. It helps to know whether the place is under water.
 */
export function nameOf(dir, away, wet) {
  lists ??= [CITIES, LANDMARKS, ISLANDS, LANDS, SEAS, ICE].map(read);
  const [cities, landmarks, islands, lands, seas, ice] = lists;
  const nearest = (list, reach, limit = 1) => {
    let best = null;
    let least = limit;
    for (const entry of list) {
      const off = (entry.dir.angleTo(dir) * R) / reach(entry);
      if (off < least) { least = off; best = entry; }
    }
    return best;
  };
  const size = (entry) => entry.reach;
  const near = Math.min(35 + away * 0.018, 210);
  const found = nearest(cities, () => 25)
    ?? nearest(landmarks, (e) => Math.max(e.reach, near * 0.3))
    ?? nearest(islands, (e) => e.reach + (wet ? (near - 35) * 2.4 : 0))
    ?? nearest(cities, () => near)
    ?? (dir.y < -0.866 ? nearest([...ice, ...seas], size, Infinity) : wet ? null : nearest(lands, size, 2))
    ?? nearest(seas, size, Infinity);
  return found.name;
}
