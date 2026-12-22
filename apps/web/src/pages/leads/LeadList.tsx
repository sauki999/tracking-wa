import {
  Box,
  Button,
  Center,
  Group,
  Loader,
  ScrollArea,
  SegmentedControl,
  Stack,
  Text,
  TextInput,
  UnstyledButton,
} from "@mantine/core";
import { useDebouncedValue } from "@mantine/hooks";
import { IconSearch } from "@tabler/icons-react";
import { useInfiniteQuery } from "@tanstack/react-query";
import dayjs from "dayjs";
import { useMemo, useState } from "react";
import { useSearchParams } from "react-router";
import { api, unwrap } from "../../lib/api";
import { formatListTime } from "../../lib/format";
import {
  computePresetRange,
  DateRangeFilter,
  type DateField,
  type DateFilterValue,
  isValidDateStr,
  isValidPreset,
} from "./DateRangeFilter";
import { LeadTags } from "./LeadTags";
import classes from "./Leads.module.css";

type Tag = "all" | "ad" | "potential" | "capi_sent";

export function LeadList({
  selectedId,
  onSelect,
  accountId,
}: {
  selectedId?: string;
  onSelect: (id: string) => void;
  accountId: string | null;
}) {
  const [params, setParams] = useSearchParams();
  const [tag, setTag] = useState<Tag>("all");
  const [search, setSearch] = useState("");
  const [q] = useDebouncedValue(search.trim(), 300);

  const dateFilter = useMemo<DateFilterValue>(() => {
    const rawPreset = params.get("preset");
    const preset = isValidPreset(rawPreset) ? rawPreset : "all";
    const rawDf = params.get("df");
    const dateField: DateField = rawDf === "last_message" ? "last_message" : "first_message";

    if (preset === "all") return { preset: "all", from: null, to: null, dateField };
    if (preset !== "custom") {
      const [from, to] = computePresetRange(preset);
      return { preset, from, to, dateField };
    }
    const rawFrom = params.get("from");
    const rawTo = params.get("to");
    if (!isValidDateStr(rawFrom)) return { preset: "all", from: null, to: null, dateField };
    const to = isValidDateStr(rawTo) ? rawTo : rawFrom;
    return { preset: "custom", from: rawFrom, to, dateField };
  }, [params]);

  const updateDateFilter = (next: DateFilterValue) => {
    const nextParams = new URLSearchParams(params);
    if (next.preset === "all" || !next.from) {
      nextParams.delete("preset");
      nextParams.delete("from");
      nextParams.delete("to");
    } else if (next.preset === "custom") {
      nextParams.set("preset", "custom");
      nextParams.set("from", next.from);
      nextParams.set("to", next.to ?? next.from);
    } else {
      nextParams.set("preset", next.preset);
      nextParams.delete("from");
      nextParams.delete("to");
    }
    if (next.dateField === "last_message") nextParams.set("df", "last_message");
    else nextParams.delete("df");
    setParams(nextParams, { replace: true });
  };

  const resetAllFilters = () => {
    setTag("all");
    setSearch("");
    updateDateFilter({ preset: "all", from: null, to: null, dateField: "first_message" });
  };

  const fromIso = dateFilter.from ? dayjs(dateFilter.from).startOf("day").toDate().toISOString() : undefined;
  const toIso = dateFilter.from
    ? dayjs(dateFilter.to ?? dateFilter.from).endOf("day").toDate().toISOString()
    : undefined;

  const list = useInfiniteQuery({
    queryKey: ["leads", { tag, accountId, q, fromIso, toIso, dateField: dateFilter.dateField }],
    initialPageParam: undefined as string | undefined,
    queryFn: ({ pageParam }) =>
      unwrap(
        api.leads.$get({
          query: {
            tag,
            accountId: accountId ?? undefined,
            q: q || undefined,
            from: fromIso,
            to: toIso,
            dateField: dateFilter.dateField,
            cursor: pageParam,
          },
        }),
      ),
    getNextPageParam: (last) => last.nextCursor ?? undefined,
  });

  const items = list.data?.pages.flatMap((p) => p.items) ?? [];
  const total = list.data?.pages[0]?.total;
  const hasFilter = tag !== "all" || !!q || (dateFilter.preset !== "all" && !!dateFilter.from);

  return (
    <Stack gap={0} h="100%">
      <Stack gap="xs" p="sm" className={classes.listHeader}>
        <TextInput
          placeholder="Cari nama, nomor, pesan"
          aria-label="Cari lead"
          leftSection={<IconSearch size={16} aria-hidden="true" />}
          value={search}
          onChange={(e) => {
            const val = e.target.value;
            setSearch(val);
          }}
        />
        <DateRangeFilter value={dateFilter} onChange={updateDateFilter} />
        <SegmentedControl
          size="xs"
          fullWidth
          value={tag}
          onChange={(v) => setTag(v as Tag)}
          data={[
            { value: "all", label: "Semua" },
            { value: "ad", label: "Iklan" },
            { value: "potential", label: "Potential" },
            { value: "capi_sent", label: "CAPI Sent" },
          ]}
        />
        {hasFilter && !list.isLoading && !list.isError && total !== undefined && (
          <Group justify="space-between" gap="xs">
            <Text size="xs" c="dimmed">
              {total} lead ditemukan
            </Text>
            <Button variant="subtle" size="compact-xs" onClick={resetAllFilters}>
              Reset filter
            </Button>
          </Group>
        )}
      </Stack>

      <ScrollArea style={{ flex: 1 }} type="auto">
        {list.isLoading && (
          <Center p="xl">
            <Stack align="center" gap="xs">
              <Loader size="sm" />
              <Text size="xs" c="dimmed">
                Memuat daftar lead...
              </Text>
            </Stack>
          </Center>
        )}
        {list.isError && (
          <Center p="xl">
            <Stack align="center" gap="xs">
              <Text c="red" size="sm" ta="center">
                Gagal memuat daftar lead: {(list.error as Error).message}
              </Text>
              <Button variant="default" size="xs" onClick={() => list.refetch()}>
                Coba lagi
              </Button>
            </Stack>
          </Center>
        )}
        {!list.isLoading && !list.isError && items.length === 0 && (
          <Center p="xl">
            <Stack align="center" gap="xs">
              <Text c="dimmed" size="sm" ta="center">
                {hasFilter
                  ? "Tidak ada lead yang cocok dengan filter saat ini."
                  : "Belum ada lead masuk untuk nomor ini."}
              </Text>
              {hasFilter && (
                <Button variant="default" size="xs" onClick={resetAllFilters}>
                  Reset filter
                </Button>
              )}
            </Stack>
          </Center>
        )}
        {items.map((l) => (
          <UnstyledButton
            key={l.id}
            className={classes.leadItem}
            data-active={l.id === selectedId || undefined}
            onClick={() => onSelect(l.id)}
          >
            <Group justify="space-between" wrap="nowrap" gap="xs">
              <Text fw={600} size="sm" truncate>
                {l.name ?? (l.phone ? `+${l.phone}` : "Tanpa nama")}
              </Text>
              <Text
                size="xs"
                c="dimmed"
                style={{ flexShrink: 0 }}
                title={
                  dateFilter.preset !== "all" && dateFilter.dateField === "first_message"
                    ? "Waktu pertama kali chat masuk"
                    : "Waktu chat terakhir"
                }
              >
                {formatListTime(
                  new Date(
                    dateFilter.preset !== "all" && dateFilter.dateField === "first_message"
                      ? l.firstMessageAt
                      : l.lastMessageAt,
                  ),
                )}
              </Text>
            </Group>
            <Text size="xs" c="dimmed" truncate mt={2}>
              {l.lastMessagePreview ?? ""}
            </Text>
            <Box mt={6}>
              <LeadTags fromAd={l.fromAd} isPotential={l.isPotential} capiSent={!!l.capiSentAt} />
            </Box>
          </UnstyledButton>
        ))}
        {list.hasNextPage && (
          <Center p="sm">
            <Button variant="subtle" size="xs" onClick={() => list.fetchNextPage()} loading={list.isFetchingNextPage}>
              Muat lebih banyak
            </Button>
          </Center>
        )}
      </ScrollArea>
    </Stack>
  );
}
