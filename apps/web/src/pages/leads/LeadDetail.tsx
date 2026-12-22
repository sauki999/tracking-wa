import {
  ActionIcon,
  Anchor,
  Badge,
  Button,
  Center,
  CopyButton,
  Divider,
  Group,
  Loader,
  Modal,
  ScrollArea,
  Stack,
  Text,
  TextInput,
  Title,
  Tooltip,
} from "@mantine/core";
import { notifications } from "@mantine/notifications";
import { IconCheck, IconCopy, IconPencil, IconRefresh } from "@tabler/icons-react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { type ReactNode, useState } from "react";
import { Link } from "react-router";
import { api, unwrap } from "../../lib/api";
import { formatDateTime } from "../../lib/format";
import { LeadActions } from "./LeadActions";
import { LeadTags } from "./LeadTags";

function Row({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div>
      <Text size="xs" c="dimmed">
        {label}
      </Text>
      <Text size="sm" component="div" style={{ wordBreak: "break-all" }}>
        {children ?? "-"}
      </Text>
    </div>
  );
}

const isSafeHttpUrl = (url: string) => /^https?:\/\//i.test(url.trim());

function Copyable({ value }: { value: string }) {
  return (
    <Group gap={4} wrap="nowrap">
      <Text size="sm" truncate>
        {value}
      </Text>
      <CopyButton value={value}>
        {({ copied, copy }) => (
          <Tooltip label={copied ? "Tersalin" : "Salin"}>
            <ActionIcon
              variant="subtle"
              color={copied ? "teal" : "gray"}
              size="xs"
              onClick={copy}
              aria-label={copied ? "Tersalin" : "Salin Ad ID"}
            >
              {copied ? <IconCheck size={14} aria-hidden="true" /> : <IconCopy size={14} aria-hidden="true" />}
            </ActionIcon>
          </Tooltip>
        )}
      </CopyButton>
    </Group>
  );
}

export function LeadDetail({ leadId }: { leadId: string }) {
  const qc = useQueryClient();
  const [editOpen, setEditOpen] = useState(false);
  const [adNameDraft, setAdNameDraft] = useState("");
  const [campaignNameDraft, setCampaignNameDraft] = useState("");

  const { data, isLoading, isError, error, refetch } = useQuery({
    queryKey: ["lead", leadId],
    queryFn: () => unwrap(api.leads[":id"].$get({ param: { id: leadId }, query: {} })),
  });
  const refreshAd = useMutation({
    mutationFn: () => unwrap(api.leads[":id"].$get({ param: { id: leadId }, query: { refreshAd: "1" } })),
    onSuccess: (next) => qc.setQueryData(["lead", leadId], next),
  });
  const saveAdMeta = useMutation({
    mutationFn: () =>
      unwrap(
        api.leads[":id"]["ad-meta"].$patch({
          param: { id: leadId },
          json: {
            adName: adNameDraft.trim() || null,
            campaignName: campaignNameDraft.trim() || null,
          },
        }),
      ),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["lead"] });
      setEditOpen(false);
      notifications.show({
        color: "teal",
        message: "Nama Ads & Campaign tersimpan untuk semua lead dengan Ad ID ini",
      });
    },
    onError: (e) => notifications.show({ color: "red", message: e.message }),
  });

  if (isLoading)
    return (
      <Center h="100%">
        <Loader size="sm" />
      </Center>
    );
  if (isError || !data)
    return (
      <Center h="100%" p="md">
        <Stack align="center" gap="xs">
          <Text size="sm" c="red" ta="center">
            Gagal memuat detail lead{error instanceof Error ? `: ${error.message}` : "."}
          </Text>
          <Button variant="default" size="xs" onClick={() => refetch()}>
            Coba lagi
          </Button>
        </Stack>
      </Center>
    );
  const { lead, account, adMeta } = data;
  const fromAd = !!(lead.ctwaClid || lead.adSourceId);
  const hasAdName = !!adMeta?.adName;

  const openEditAdMeta = () => {
    setAdNameDraft(adMeta?.adName ?? "");
    setCampaignNameDraft(adMeta?.campaignName ?? "");
    setEditOpen(true);
  };

  return (
    <ScrollArea h="100%" type="auto">
      <Stack p="md" gap="md">
        <div>
          <Title order={4}>{lead.name ?? "Tanpa nama"}</Title>
          <Text size="sm" c="dimmed">
            {lead.phone ? `+${lead.phone}` : "Nomor disembunyikan WhatsApp (LID)"}
          </Text>
          <Group mt={6}>
            <LeadTags fromAd={fromAd} isPotential={lead.isPotential} capiSent={!!lead.capiSentAt} />
          </Group>
        </div>

        <Stack gap="xs">
          <Row label="Masuk ke nomor">
            {account.phone ? `+${account.phone}` : "-"}
            {account.label ? ` · ${account.label}` : ""}
          </Row>
          <Row label="Chat pertama">{formatDateTime(new Date(lead.firstMessageAt))}</Row>
          <Row label="Jumlah pesan">
            {lead.msgInCount} dari customer · {lead.msgOutCount} dari admin
          </Row>
        </Stack>

        <Divider label="Sumber iklan" labelPosition="left" />
        {fromAd ? (
          <Stack gap="xs">
            <Row label="Nama Ads">
              {hasAdName ? (
                adMeta.adName
              ) : lead.adHeadline ? (
                <>
                  <span>{lead.adHeadline}</span>
                  <Text size="xs" c="dimmed">
                    Judul iklan dari WA
                  </Text>
                </>
              ) : (
                "-"
              )}
            </Row>
            <Row label="Nama Campaign">{adMeta?.campaignName ?? "-"}</Row>
            {lead.adSourceId && (
              <Group gap="xs" wrap="wrap" align="center">
                <Button
                  variant="light"
                  size="compact-xs"
                  leftSection={<IconPencil size={12} aria-hidden="true" />}
                  onClick={openEditAdMeta}
                >
                  Ubah nama
                </Button>
                {adMeta?.status !== "ok" && (
                  <Button
                    variant="subtle"
                    size="compact-xs"
                    leftSection={<IconRefresh size={12} aria-hidden="true" />}
                    loading={refreshAd.isPending}
                    onClick={() => refreshAd.mutate()}
                  >
                    Tarik dari Meta
                  </Button>
                )}
              </Group>
            )}
            {lead.adSourceId && adMeta?.status !== "ok" && (
              <Text size="xs" c="dimmed">
                {adMeta?.status === "error"
                  ? "Gagal menarik otomatis dari Meta. Kamu bisa isi manual lewat Ubah nama."
                  : "Isi manual sekali per Ad ID lewat Ubah nama, atau isi Token Meta Ads di "}
                {adMeta?.status !== "error" && (
                  <Anchor component={Link} to="/app/pixels" size="xs">
                    menu Pixel
                  </Anchor>
                )}
                {adMeta?.status !== "error" && " untuk tarik otomatis."}
              </Text>
            )}
            <Row label="Ad ID">{lead.adSourceId ? <Copyable value={lead.adSourceId} /> : null}</Row>
            <Row label="CTWA Click ID">
              {lead.ctwaClid ? (
                <Badge color="teal" variant="light" size="sm">
                  Terekam
                </Badge>
              ) : (
                <Badge color="gray" variant="light" size="sm">
                  Tidak ada
                </Badge>
              )}
            </Row>
            {lead.adSourceUrl && isSafeHttpUrl(lead.adSourceUrl) && (
              <Row label="Link">
                <Anchor href={lead.adSourceUrl.trim()} target="_blank" rel="noopener noreferrer" size="sm">
                  Buka iklan
                </Anchor>
              </Row>
            )}
          </Stack>
        ) : (
          <Text size="sm" c="dimmed">
            Chat ini tidak berasal dari iklan Click-to-WhatsApp.
          </Text>
        )}

        <Divider label="Meta Conversions API" labelPosition="left" />
        <LeadActions data={data} />
      </Stack>

      <Modal
        opened={editOpen}
        onClose={() => setEditOpen(false)}
        title="Atur Nama Ads & Campaign"
        centered
      >
        <form
          onSubmit={(e) => {
            e.preventDefault();
            saveAdMeta.mutate();
          }}
        >
          <Stack gap="sm">
            <Text size="xs" c="dimmed">
              Ad ID: <Text span fw={600} c="var(--mantine-color-text)">{lead.adSourceId}</Text>. Perubahan ini otomatis
              berlaku untuk semua lead lama dan baru dengan Ad ID yang sama.
            </Text>
            <TextInput
              label="Nama Ads"
              placeholder="Contoh: Video SHM 01 - Hook Tanah"
              maxLength={200}
              value={adNameDraft}
              onChange={(e) => {
                const val = e.target.value;
                setAdNameDraft(val);
              }}
              data-autofocus
            />
            <TextInput
              label="Nama Campaign"
              placeholder="Contoh: CTWA - Nasira Properti - Des 2026"
              maxLength={200}
              value={campaignNameDraft}
              onChange={(e) => {
                const val = e.target.value;
                setCampaignNameDraft(val);
              }}
            />
            <Text size="xs" c="dimmed">
              Kosongkan keduanya untuk mereset ke tampilan default.
            </Text>
            <Group justify="flex-end" mt="xs">
              <Button variant="default" mih={40} onClick={() => setEditOpen(false)}>
                Batal
              </Button>
              <Button type="submit" mih={40} loading={saveAdMeta.isPending}>
                Simpan
              </Button>
            </Group>
          </Stack>
        </form>
      </Modal>
    </ScrollArea>
  );
}
