(function (root) {
  'use strict';

  // Expanded IEEE MA-L assignments for common LAN devices. Brand and device icon are separate hints.
  const entries = [
    ['Apple', '', '0017F2 001CB3 0023DF 002500 003EE1 14109F 28CFE9 3C0754 40A6D9 542696 600308 68A86D 705681 7831C1 8C8590 A45E60 ACBC32 B8E856 C82A14 D023DB DC2B2A E0B9BA F01898 F45C89'],
    ['Xiaomi', 'phone', '0C1DAF 14F65A 286C07 3480B3 38A4ED 50642B 640980 64B473 742344 7C1DD9 8CBEBE 98FAE3 A45046 B0E235 C46AB7 D4970B F0B429 F8A45F'],
    ['Huawei', 'phone', '001882 00259E 00464B 00E0FC 04F938 104780 18C58A 20F3A3 283152 346BD3 485702 548998 60DE44 70723C 80B686 9C28EF AC853D C85195 D46AA8 E0247F F4DCDA'],
    ['Honor', 'phone', '047975 0CB789 24AECC 3C0518 68A0F6 84A9C4 C493D9'],
    ['OPPO', 'phone', '00CAE0 084ACF 14472D 2C5BB8 3CA308 6C5C14 8C0D76 A43D78 BC3AEA E8BBA8'],
    ['vivo', 'phone', '0C7A15 244B03 4851B7 64A2F9 84C7EA BC239F BC9829 C4ABB2 D05349'],
    ['OnePlus', 'phone', '94652D AC3743 C0EEFB'],
    ['Samsung', 'phone', '001632 001D25 002119 002454 08D42B 14F42A 244B81 3423BA 5001BB 5C0A5B 78471D 88329B A0821F B43A28 CC07AB D022BE E4121D F025B7'],
    ['Google', 'phone', '3C5AB4 546009 94EB2C D86C63 F4F5D8'],
    ['Lenovo', 'monitor', '000AE4 0012FE 1436C6 28D244 40B034 507B9D 60D9C7 70720D 8C1645 98FA9B C85B76 F0761C'],
    ['ASUS', 'monitor', '0011D8 001FC6 049226 08606E 10BF48 1C872C 2CFDA1 3085A9 38D547 4CEDFB 50465D 6045CB 74D02B 90E6BA AC220B BCEE7B D850E6 F07959'],
    ['MSI', 'monitor', '002421 04D9F5 2CF05D 309C23 448A5B 50EBF6 D8BBC1'],
    ['Gigabyte', 'monitor', '001A4D 1C1B0D 408D5C 50E549 74D435 902B34 B42E99 E0D55E'],
    ['Dell', 'monitor', '001422 001E4F 14FEB5 180373 18A99B 24B6FD 3417EB 54BF64 74E6E2 848F69 B083FE D4BED9 F01FAF'],
    ['HP', 'monitor', '001083 001CC4 00215A 101F74 18A905 2C44FD 3CD92B 480FCF 645106 80C16E A0481C B4B52F D89D67 EC9A74'],
    ['Acer', 'monitor', '001D72 00235A 206A8A 386077 6C71D9 C01885'],
    ['Microsoft', 'monitor', '00155D 0050F2 281878 3059B7 501AC5 6045BD 7C1E52 B40EDE C83F26'],
    ['Intel', '', '001B21 001E67 00216A 0C54A5 185E0F 3413E8 3CFDFE 4851B7 5C514F 6805CA 7C7A91 8086F2 90E2BA A0C589 B46BFC D43D7E E4A7A0 F81654'],
    ['Realtek', '', '00E04C 107B44 525400 74DA38 801F02 B06EBF'],
    ['Qualcomm', '', '00037F 001374 8CFDF0'],
    ['Broadcom', '', '001018 00904C B4FBE4'],
    ['TP-Link', 'router', '14CC20 1C3BF3 30B5C2 50C7BF 54E6FC 647002 74DA88 8416F9 98DAC4 A0F3C1 B04E26 C04A00 D80D17 E8DE27 F4F26D'],
    ['Mercury', 'router', '002586 14E6E4 388345 8C210A BC4699'],
    ['Tenda', 'router', '0495E6 500FF5 B40F3B C83A35 D83214'],
    ['H3C', 'router', '000FE2 002389 3891D5 5866BA 70F96D C4CAD9'],
    ['Ruijie', 'router', '001A4B 00D0F8 58696C 800588 C0B8E6'],
    ['ZTE', 'router', '0019C6 002293 146080 34E0CF 5422F8 789682 9C6121 C864C7'],
    ['Netgear', 'router', '00146C 001E2A 204E7F 28C68E 4494FC 6CB0CE 841B5E A021B7 C03F0E E0469A'],
    ['MikroTik', 'router', '000C42 18FD74 488F5A 64D154 B869F4 CC2DE0 D4CA6D E48D8C'],
    ['Ubiquiti', 'router', '002722 0418D6 18E829 24A43C 44D9E7 687251 7483C2 802AA8 B4FBE4 DC9FDB F09FC2'],
    ['Synology', 'nas', '001132 9009D0'],
    ['QNAP', 'nas', '00089B 245EBE'],
    ['UGREEN', 'nas', '6C5AB0 9C9D7E'],
    ['Nintendo', 'gamepad', '0009BF 0017AB 0019FD 001AE9 001BEA 001CBA 001FC5 0022AA 0023CC 00241E 0025A0 2C10C1 34AF2C 40D28A 58BDA3 7CBB8A 98B6E9 B8AE6E CC9E00 E84ECE'],
    ['Sony', 'gamepad', '001FA7 00248D 00D9D1 280DFC 709E29 A8E3EE BC60A7 C863F1 F8461C'],
    ['Valve', 'gamepad', 'E0319E B85AF7'],
    ['Raspberry Pi', 'monitor', '28CDC1 B827EB D83ADD DCA632 E45F01'],
    ['Espressif IoT', '', '240AC4 30AEA4 5CCF7F 84CCA8 A4CF12 BCFF4D CC50E3 ECFABC'],
    ['VMware', 'monitor', '000569 000C29 001C14 005056'],
    ['VirtualBox', 'monitor', '080027']
  ];

  const prefixes = new Map();
  for (const [brand, icon, list] of entries) {
    for (const raw of list.split(/\s+/)) {
      const prefix = raw.trim().toUpperCase();
      if (prefix.length === 6) prefixes.set(prefix, Object.freeze({ brand, icon, randomized: false }));
    }
  }

  function normalize(value) {
    const text = String(value ?? '').trim();
    if (!/^(?:[0-9a-f]{12}|(?:[0-9a-f]{2}:){5}[0-9a-f]{2}|(?:[0-9a-f]{2}-){5}[0-9a-f]{2}|(?:[0-9a-f]{4}\.){2}[0-9a-f]{4})$/i.test(text))
      return '';
    const mac = text.replace(/[:.\-]/g, '').toUpperCase();
    return mac !== '000000000000' && !(parseInt(mac.slice(0, 2), 16) & 1) ? mac : '';
  }

  function isRandomized(value) {
    const mac = normalize(value);
    return !!(mac && (parseInt(mac.slice(0, 2), 16) & 2));
  }

  function lookup(value) {
    const mac = normalize(value);
    if (!mac) return null;
    if (parseInt(mac.slice(0, 2), 16) & 2) {
      return Object.freeze({ brand: '随机隐私 MAC', icon: '', randomized: true });
    }
    return prefixes.get(mac.slice(0, 6)) || null;
  }

  root.SL_OUI = Object.freeze({ normalize, isRandomized, lookup });
})(globalThis);
