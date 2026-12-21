import volleyballSvg from 'lucide-static/icons/volleyball.svg?raw';
import calendarSvg from 'lucide-static/icons/calendar.svg?raw';
import calendarClockSvg from 'lucide-static/icons/calendar-clock.svg?raw';
import clockSvg from 'lucide-static/icons/clock.svg?raw';
import checkSvg from 'lucide-static/icons/check.svg?raw';
import xSvg from 'lucide-static/icons/x.svg?raw';
import chevronDownSvg from 'lucide-static/icons/chevron-down.svg?raw';
import chevronLeftSvg from 'lucide-static/icons/chevron-left.svg?raw';
import chevronRightSvg from 'lucide-static/icons/chevron-right.svg?raw';
import plusSvg from 'lucide-static/icons/plus.svg?raw';
import minusSvg from 'lucide-static/icons/minus.svg?raw';
import searchSvg from 'lucide-static/icons/search.svg?raw';
import slidersSvg from 'lucide-static/icons/sliders-horizontal.svg?raw';
import receiptSvg from 'lucide-static/icons/receipt-text.svg?raw';
import refreshSvg from 'lucide-static/icons/refresh-cw.svg?raw';
import banSvg from 'lucide-static/icons/ban.svg?raw';
import usersSvg from 'lucide-static/icons/users.svg?raw';
import buildingSvg from 'lucide-static/icons/building-2.svg?raw';
import chartSvg from 'lucide-static/icons/bar-chart-3.svg?raw';
import userSvg from 'lucide-static/icons/user.svg?raw';
import logOutSvg from 'lucide-static/icons/log-out.svg?raw';
import uploadSvg from 'lucide-static/icons/upload.svg?raw';
import trashSvg from 'lucide-static/icons/trash-2.svg?raw';
import copySvg from 'lucide-static/icons/copy.svg?raw';
import externalSvg from 'lucide-static/icons/external-link.svg?raw';
import alertSvg from 'lucide-static/icons/alert-triangle.svg?raw';
import infoSvg from 'lucide-static/icons/info.svg?raw';
import moreSvg from 'lucide-static/icons/more-horizontal.svg?raw';
import downloadSvg from 'lucide-static/icons/download.svg?raw';
import shieldSvg from 'lucide-static/icons/shield-check.svg?raw';
import columnsSvg from 'lucide-static/icons/columns-3.svg?raw';

const ICONS = {
  volleyball: volleyballSvg,
  calendar: calendarSvg,
  'calendar-clock': calendarClockSvg,
  clock: clockSvg,
  check: checkSvg,
  x: xSvg,
  'chevron-down': chevronDownSvg,
  'chevron-left': chevronLeftSvg,
  'chevron-right': chevronRightSvg,
  plus: plusSvg,
  minus: minusSvg,
  search: searchSvg,
  sliders: slidersSvg,
  receipt: receiptSvg,
  refresh: refreshSvg,
  ban: banSvg,
  users: usersSvg,
  building: buildingSvg,
  chart: chartSvg,
  user: userSvg,
  'log-out': logOutSvg,
  upload: uploadSvg,
  trash: trashSvg,
  copy: copySvg,
  external: externalSvg,
  alert: alertSvg,
  info: infoSvg,
  more: moreSvg,
  download: downloadSvg,
  shield: shieldSvg,
  columns: columnsSvg,
} as const;

export type IconName = keyof typeof ICONS;

export function Icon({ name, size = 16, className = '' }: {
  name: IconName;
  size?: number;
  className?: string;
}) {
  return (
    <span
      class={`icon-box${className ? ` ${className}` : ''}`}
      style={{ width: size, height: size }}
      aria-hidden="true"
      dangerouslySetInnerHTML={{ __html: ICONS[name] }}
    />
  );
}

export function BrandMark({ size = 28 }: { size?: number }) {
  return (
    <span class="brand-mark" style={{ width: size, height: size }} aria-hidden="true">
      <Icon name="volleyball" size={Math.round(size * 0.62)} />
    </span>
  );
}
