export const presetColors = [
    '#000000', '#404040', '#808080', '#C0C0C0', '#E6E6E6', '#FFFFFF',
    '#E53935', '#F57C00', '#FBC02D', '#43A047', '#1E88E5', '#8E24AA',
];

// macOS Crayons.clr, converted to 8-bit sRGB.
export const pencilColors = [
    ['Licorice', '#000000'],
    ['Lead', '#212121'],
    ['Tungsten', '#424242'],
    ['Iron', '#5E5E5E'],
    ['Steel', '#797979'],
    ['Tin', '#919191'],
    ['Nickel', '#929292'],
    ['Aluminum', '#A9A9A9'],
    ['Magnesium', '#C0C0C0'],
    ['Silver', '#D6D6D6'],
    ['Mercury', '#EBEBEB'],
    ['Snow', '#FFFFFF'],

    ['Cayenne', '#941100'],
    ['Mocha', '#945200'],
    ['Asparagus', '#929000'],
    ['Fern', '#4F8F00'],
    ['Clover', '#008F00'],
    ['Moss', '#009051'],
    ['Teal', '#009193'],
    ['Ocean', '#005493'],
    ['Midnight', '#011993'],
    ['Eggplant', '#531B93'],
    ['Plum', '#942193'],
    ['Maroon', '#941751'],

    ['Maraschino', '#FF2600'],
    ['Tangerine', '#FF9300'],
    ['Lemon', '#FFFB00'],
    ['Lime', '#8EFA00'],
    ['Spring', '#00F900'],
    ['Sea Foam', '#00FA92'],
    ['Turquoise', '#00FDFF'],
    ['Aqua', '#0096FF'],
    ['Blueberry', '#0433FF'],
    ['Grape', '#9437FF'],
    ['Magenta', '#FF40FF'],
    ['Strawberry', '#FF2F92'],

    ['Salmon', '#FF7E79'],
    ['Cantaloupe', '#FFD479'],
    ['Banana', '#FFFC79'],
    ['Honeydew', '#D4FB79'],
    ['Flora', '#73FA79'],
    ['Spindrift', '#73FCD6'],
    ['Ice', '#73FDFF'],
    ['Sky', '#76D6FF'],
    ['Orchid', '#7A81FF'],
    ['Lavender', '#D783FF'],
    ['Bubblegum', '#FF85FF'],
    ['Carnation', '#FF8AD8'],
];

export function hexToRgb(hex) {
    return [1, 3, 5].map((start) => Number.parseInt(hex.slice(start, start + 2), 16));
}

export function rgbToHex(channels) {
    return '#' + channels.map((channel) => Number(channel).toString(16).padStart(2, '0')).join('').toUpperCase();
}

export function isRgbChannel(value) {
    return /^\d{1,3}$/u.test(value) && Number(value) <= 255;
}
