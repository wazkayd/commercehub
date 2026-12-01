import type { ComponentType, SVGProps } from "react";
import {
  BatteryIcon,
  BluetoothIcon,
  BoxIcon,
  CheckIcon,
  DropletIcon,
  FeatherIcon,
  LayersIcon,
  ShieldCheckIcon,
  SunIcon,
  WaveIcon,
} from "../icons";

type IconComponent = ComponentType<SVGProps<SVGSVGElement>>;

/** The first matching keyword picks the icon. The icon is decoration: the feature text carries the meaning. */
const ICONS: Array<[RegExp, IconComponent]> = [
  [/noise|sound|microphone|stereo|calls/i, WaveIcon],
  [/battery|hours|charge|rechargeable|playtime/i, BatteryIcon],
  [/bluetooth|wireless|usb|pair/i, BluetoothIcon],
  [/water|splash|sweat|leak|insulat|ml\b/i, DropletIcon],
  [/light|bright|colour temperature|uv|warm/i, SunIcon],
  [/set of|pieces|holds|litre|sleeve|pocket/i, LayersIcon],
  [/leather|canvas|linen|cotton|ceramic|steel|soy|wax|matte|lining|filling|cover/i, FeatherIcon],
  [/safe|resistant|stable|weighted|protect/i, ShieldCheckIcon],
  [/centimetres|inch|mm\b|size|fits|slim/i, BoxIcon],
];

export function featureIcon(feature: string): IconComponent {
  return ICONS.find(([pattern]) => pattern.test(feature))?.[1] ?? CheckIcon;
}
