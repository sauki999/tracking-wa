import "dayjs/locale/id";

import { ActionIcon, Box, Button, Group, Modal, Popover, SegmentedControl, Stack, Text } from "@mantine/core";
import { DatePicker } from "@mantine/dates";
import { useMediaQuery } from "@mantine/hooks";
import { IconCalendar, IconCheck, IconChevronDown, IconX } from "@tabler/icons-react";
import dayjs from "dayjs";
import { useState } from "react";
import classes from "./DateRangeFilter.module.css";

export type DatePreset =
  | "all"
  | "today"
  | "yesterday"
  | "last_7d"
  | "last_14d"
  | "last_30d"
  | "this_month"
  | "last_month"
  | "custom";

export type DateField = "last_message" | "first_message";

export type DateFilterValue = {
  preset: DatePreset;
  from: string | null; // YYYY-MM-DD
  to: string | null; // YYYY-MM-DD
  dateField: DateField;
};

type PresetOption = { value: Exclude<DatePreset, "custom">; label: string };

const PRESETS: PresetOption[] = [
  { value: "all", label: "Sepanjang waktu" },
  { value: "today", label: "Hari ini" },
  { value: "yesterday", label: "Kemarin" },
  { value: "last_7d", label: "7 hari terakhir" },
  { value: "last_14d", label: "14 hari terakhir" },
  { value: "last_30d", label: "30 hari terakhir" },
  { value: "this_month", label: "Bulan ini" },
  { value: "last_month", label: "Bulan lalu" },
];

const shortDateFmt = new Intl.DateTimeFormat("id-ID", { day: "numeric", month: "short" });
const fullDateFmt = new Intl.DateTimeFormat("id-ID", { day: "numeric", month: "short", year: "numeric" });

export function isValidDateStr(s: string | null): s is string {
  return !!s && /^\d{4}-\d{2}-\d{2}$/.test(s) && dayjs(s).isValid();
}

export function isValidPreset(s: string | null): s is DatePreset {
  return (
    s === "all" ||
    s === "today" ||
    s === "yesterday" ||
    s === "last_7d" ||
    s === "last_14d" ||
    s === "last_30d" ||
    s === "this_month" ||
    s === "last_month" ||
    s === "custom"
  );
}

export function computePresetRange(preset: Exclude<DatePreset, "all" | "custom">): [string, string] {
  const now = dayjs();
  const fmt = (d: dayjs.Dayjs) => d.format("YYYY-MM-DD");
  switch (preset) {
    case "today":
      return [fmt(now), fmt(now)];
    case "yesterday": {
      const y = now.subtract(1, "day");
      return [fmt(y), fmt(y)];
    }
    case "last_7d":
      return [fmt(now.subtract(6, "day")), fmt(now)];
    case "last_14d":
      return [fmt(now.subtract(13, "day")), fmt(now)];
    case "last_30d":
      return [fmt(now.subtract(29, "day")), fmt(now)];
    case "this_month":
      return [fmt(now.startOf("month")), fmt(now)];
    case "last_month": {
      const prev = now.subtract(1, "month");
      return [fmt(prev.startOf("month")), fmt(prev.endOf("month"))];
    }
  }
}

export function formatDateRange(from: string | null, to: string | null): string {
  if (!from) return "Sepanjang waktu";
  const start = dayjs(from).toDate();
  const end = dayjs(to ?? from).toDate();
  if (from === (to ?? from)) return fullDateFmt.format(start);
  const sameYear = start.getFullYear() === end.getFullYear();
  return `${sameYear ? shortDateFmt.format(start) : fullDateFmt.format(start)} - ${fullDateFmt.format(end)}`;
}

export function formatTriggerLabel(val: DateFilterValue): string {
  if (val.preset === "all" || !val.from) return "Sepanjang waktu";
  const presetItem = PRESETS.find((p) => p.value === val.preset);
  const rangeText = formatDateRange(val.from, val.to);
  if (presetItem && val.preset !== "all") {
    return `${presetItem.label} (${rangeText})`;
  }
  return rangeText;
}

export function DateRangeFilter({
  value,
  onChange,
}: {
  value: DateFilterValue;
  onChange: (next: DateFilterValue) => void;
}) {
  const isMobile = useMediaQuery("(max-width: 48em)");
  const [opened, setOpened] = useState(false);

  const todayStr = dayjs().format("YYYY-MM-DD");
  const [draftPreset, setDraftPreset] = useState<DatePreset>(value.preset);
  const [draftRange, setDraftRange] = useState<[string | null, string | null]>([value.from, value.to]);
  const [draftField, setDraftField] = useState<DateField>(value.dateField);
  const [calendarMonth, setCalendarMonth] = useState<string>(value.to ?? value.from ?? todayStr);

  const openPicker = () => {
    setDraftPreset(value.preset);
    setDraftRange([value.from, value.to]);
    setDraftField(value.dateField);
    setCalendarMonth(value.to ?? value.from ?? todayStr);
    setOpened(true);
  };

  const selectPreset = (preset: Exclude<DatePreset, "custom">) => {
    setDraftPreset(preset);
    if (preset === "all") {
      setDraftRange([null, null]);
      return;
    }
    const range = computePresetRange(preset);
    setDraftRange(range);
    setCalendarMonth(range[1]);
  };

  const handleCalendarChange = (range: [string | null, string | null]) => {
    setDraftRange(range);
    setDraftPreset(range[0] ? "custom" : "all");
  };

  const applyDraft = () => {
    if (draftPreset === "all" || !draftRange[0]) {
      onChange({ preset: "all", from: null, to: null, dateField: draftField });
    } else {
      const start = draftRange[0];
      const end = draftRange[1] ?? draftRange[0];
      onChange({ preset: draftPreset, from: start, to: end, dateField: draftField });
    }
    setOpened(false);
  };

  const resetAll = () => {
    onChange({ preset: "all", from: null, to: null, dateField: "first_message" });
    setDraftPreset("all");
    setDraftRange([null, null]);
    setDraftField("first_message");
    setOpened(false);
  };

  const isActive = value.preset !== "all" && !!value.from;
  const canApply = draftPreset === "all" || (!!draftRange[0] && !!draftRange[1]);
  const draftSummary = draftPreset === "all" || !draftRange[0] ? "Sepanjang waktu" : formatDateRange(draftRange[0], draftRange[1]);

  const fieldSelector = (
    <Box>
      <Text size="xs" fw={500} c="dimmed" mb={4}>
        Berdasarkan
      </Text>
      <SegmentedControl
        fullWidth
        size={isMobile ? "sm" : "xs"}
        value={draftField}
        onChange={(v) => setDraftField(v as DateField)}
        data={[
          { value: "first_message", label: "Lead masuk (pertama)" },
          { value: "last_message", label: "Chat terakhir" },
        ]}
      />
    </Box>
  );

  const calendar = (
    <DatePicker
      type="range"
      allowSingleDateInRange
      locale="id"
      maxDate={todayStr}
      value={draftRange}
      date={calendarMonth}
      onDateChange={setCalendarMonth}
      onChange={handleCalendarChange}
    />
  );

  const triggerButton = (
    <div className={classes.triggerRow}>
      <button
        type="button"
        className={classes.triggerBtn}
        data-active={isActive || undefined}
        onClick={() => (opened ? setOpened(false) : openPicker())}
        aria-expanded={opened}
        aria-haspopup="dialog"
      >
        <Group gap={6} wrap="nowrap" style={{ minWidth: 0 }}>
          <IconCalendar size={15} aria-hidden="true" style={{ flexShrink: 0 }} />
          <span className={classes.triggerLabel}>{formatTriggerLabel(value)}</span>
        </Group>
        <IconChevronDown size={14} aria-hidden="true" style={{ flexShrink: 0 }} />
      </button>
      {isActive && (
        <ActionIcon
          className={classes.clearBtn}
          variant="subtle"
          color="gray"
          size={isMobile ? 44 : 36}
          onClick={resetAll}
          aria-label="Hapus filter tanggal"
        >
          <IconX size={16} aria-hidden="true" />
        </ActionIcon>
      )}
    </div>
  );

  if (isMobile) {
    return (
      <>
        {triggerButton}
        <Modal
          opened={opened}
          onClose={() => setOpened(false)}
          title="Filter tanggal"
          centered
          size="md"
        >
          <Stack gap="md">
            <Group gap={6} wrap="wrap">
              {PRESETS.map((p) => {
                const active = draftPreset === p.value;
                return (
                  <button
                    key={p.value}
                    type="button"
                    className={classes.mobilePresetChip}
                    data-active={active || undefined}
                    aria-pressed={active}
                    onClick={() => selectPreset(p.value)}
                  >
                    {active && <IconCheck size={14} aria-hidden="true" />}
                    <span>{p.label}</span>
                  </button>
                );
              })}
            </Group>

            {fieldSelector}

            <Group justify="center">{calendar}</Group>

            <Stack gap="xs">
              <Text size="xs" c="dimmed" ta="center">
                Rentang dipilih: <Text span fw={600} c="var(--mantine-color-text)">{draftSummary}</Text>
              </Text>
              <Group grow gap="xs">
                <Button variant="default" mih={44} onClick={resetAll}>
                  Reset
                </Button>
                <Button mih={44} onClick={applyDraft} disabled={!canApply}>
                  Terapkan
                </Button>
              </Group>
            </Stack>
          </Stack>
        </Modal>
      </>
    );
  }

  return (
    <Popover opened={opened} onChange={setOpened} position="bottom-start" shadow="md" trapFocus withinPortal>
      <Popover.Target>{triggerButton}</Popover.Target>
      <Popover.Dropdown p={0}>
        <div className={classes.desktopPanel}>
          <div className={classes.desktopBody}>
            <div className={classes.presetCol} role="group" aria-label="Pilihan cepat rentang tanggal">
              {PRESETS.map((p) => {
                const active = draftPreset === p.value;
                return (
                  <button
                    key={p.value}
                    type="button"
                    className={classes.presetBtn}
                    data-active={active || undefined}
                    aria-pressed={active}
                    onClick={() => selectPreset(p.value)}
                  >
                    <span>{p.label}</span>
                    {active && <IconCheck size={14} aria-hidden="true" />}
                  </button>
                );
              })}
            </div>
            <div className={classes.calendarCol}>
              {fieldSelector}
              {calendar}
            </div>
          </div>
          <div className={classes.footer}>
            <Text size="xs" c="dimmed" truncate>
              {draftSummary}
            </Text>
            <Group gap="xs" wrap="nowrap">
              <Button variant="default" size="xs" onClick={resetAll}>
                Reset
              </Button>
              <Button size="xs" onClick={applyDraft} disabled={!canApply}>
                Terapkan
              </Button>
            </Group>
          </div>
        </div>
      </Popover.Dropdown>
    </Popover>
  );
}
