import { MultiSelect, Radio, Stack } from "@mantine/core";
import { useQuery } from "@tanstack/react-query";
import { api, unwrap } from "../lib/api";

type Props = {
  applyAll: boolean;
  onApplyAllChange: (v: boolean) => void;
  waAccountIds: string[];
  onWaAccountIdsChange: (v: string[]) => void;
  error?: string;
};

/** Pilihan cakupan: semua nomor atau nomor tertentu (Pixel & Trigger) */
export function ScopeField({ applyAll, onApplyAllChange, waAccountIds, onWaAccountIdsChange, error }: Props) {
  const accounts = useQuery({ queryKey: ["wa-accounts"], queryFn: () => unwrap(api["wa-accounts"].$get()) });
  return (
    <Stack gap="xs">
      <Radio.Group label="Berlaku untuk" value={applyAll ? "all" : "some"} onChange={(v) => onApplyAllChange(v === "all")}>
        <Stack gap={6} mt={6}>
          <Radio value="all" label="Semua nomor milik Anda" />
          <Radio value="some" label="Nomor tertentu" />
        </Stack>
      </Radio.Group>
      {!applyAll && (
        <MultiSelect
          placeholder="Pilih nomor"
          value={waAccountIds}
          onChange={onWaAccountIdsChange}
          error={error}
          searchable
          data={(accounts.data ?? []).map((a) => ({
            value: a.id,
            label: a.phone ? `+${a.phone}${a.label ? ` · ${a.label}` : ""}` : (a.label ?? "Nomor belum terhubung"),
          }))}
        />
      )}
    </Stack>
  );
}
