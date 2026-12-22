import {
  ActionIcon,
  Badge,
  Button,
  Card,
  Center,
  Group,
  Loader,
  Menu,
  Modal,
  PasswordInput,
  Select,
  SimpleGrid,
  Stack,
  Table,
  Text,
  TextInput,
  Title,
} from "@mantine/core";
import { useDebouncedValue } from "@mantine/hooks";
import { modals } from "@mantine/modals";
import { notifications } from "@mantine/notifications";
import {
  IconBan,
  IconDots,
  IconLogin,
  IconPencil,
  IconPlus,
  IconSearch,
  IconTrash,
  IconUserCheck,
} from "@tabler/icons-react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { useNavigate } from "react-router";
import { api, unwrap } from "../../lib/api";
import { formatDate } from "../../lib/format";
import { useMe } from "../../lib/queries";
import { type Role, isOwner, roleColor, roleLabel } from "../../lib/roles";

type User = Awaited<ReturnType<typeof fetchUsers>>[number];
const fetchUsers = (q?: string) => unwrap(api.panel.users.$get({ query: { q } }));

const OWNER_ROLE_OPTIONS = [
  { value: "user", label: "CS" },
  { value: "admin", label: "Manager" },
  { value: "owner", label: "Owner" },
];

function Stat({ label, value }: { label: string; value: string | number }) {
  return (
    <Card withBorder>
      <Text size="xs" c="dimmed">
        {label}
      </Text>
      <Text fw={800} size="xl">
        {value}
      </Text>
    </Card>
  );
}

export function UsersPage() {
  const qc = useQueryClient();
  const navigate = useNavigate();
  const { data: me } = useMe();
  const meIsOwner = isOwner(me?.user.role);
  const meIsPrimaryOwner = !!me?.user.isPrimaryOwner;
  const isImpersonating = !!me?.impersonating;

  const [search, setSearch] = useState("");
  const [q] = useDebouncedValue(search.trim(), 300);
  const [createOpened, setCreateOpened] = useState(false);
  const [form, setForm] = useState({ name: "", email: "", password: "", role: "user" as Role });

  const [editUser, setEditUser] = useState<User | null>(null);
  const [editForm, setEditForm] = useState({ name: "", email: "", password: "", role: "user" as Role });

  const users = useQuery({ queryKey: ["panel-users", q], queryFn: () => fetchUsers(q || undefined) });
  const stats = useQuery({ queryKey: ["panel-stats"], queryFn: () => unwrap(api.panel.stats.$get()), refetchInterval: 30_000 });
  const refresh = () => qc.invalidateQueries({ queryKey: ["panel-users"] });

  const canManageUser = (u: User) => {
    if (meIsOwner) {
      if (u.role !== "owner") return true;
      return meIsPrimaryOwner && !u.isPrimaryOwner;
    }
    return u.role === "user";
  };

  const canEditUser = (u: User) => canManageUser(u) || u.id === me?.user.id;
  const canSuspendOrDelete = (u: User) => canManageUser(u) && u.id !== me?.user.id && !u.isPrimaryOwner;
  const canImpersonate = (u: User) => meIsOwner && !isImpersonating && u.role !== "owner" && !u.suspended;
  const hasAnyAction = (u: User) => canEditUser(u) || canImpersonate(u) || canSuspendOrDelete(u);

  const create = useMutation({
    mutationFn: () =>
      unwrap(
        api.panel.users.$post({
          json: {
            ...form,
            role: meIsOwner ? form.role : "user",
          },
        }),
      ),
    onSuccess: () => {
      notifications.show({ color: "teal", message: "User berhasil ditambahkan" });
      setCreateOpened(false);
      setForm({ name: "", email: "", password: "", role: "user" });
      refresh();
    },
    onError: (e) => notifications.show({ color: "red", message: e.message }),
  });

  const update = useMutation({
    mutationFn: () => {
      if (!editUser) return Promise.resolve();
      const payload: { name: string; email: string; role?: Role; password?: string } = {
        name: editForm.name,
        email: editForm.email,
      };
      if (meIsOwner && editUser.id !== me?.user.id && !editUser.isPrimaryOwner) {
        payload.role = editForm.role;
      }
      if (editForm.password.trim()) {
        payload.password = editForm.password.trim();
      }
      return unwrap(api.panel.users[":id"].$patch({ param: { id: editUser.id }, json: payload }));
    },
    onSuccess: () => {
      notifications.show({ color: "teal", message: "Data user berhasil diperbarui" });
      setEditUser(null);
      refresh();
    },
    onError: (e) => notifications.show({ color: "red", message: e.message }),
  });

  const patch = useMutation({
    mutationFn: (p: { id: string; json: { suspended?: boolean } }) =>
      unwrap(api.panel.users[":id"].$patch({ param: { id: p.id }, json: p.json })),
    onSuccess: () => {
      notifications.show({ color: "teal", message: "Tersimpan" });
      refresh();
    },
    onError: (e) => notifications.show({ color: "red", message: e.message }),
  });

  const removeUser = useMutation({
    mutationFn: (id: string) => unwrap(api.panel.users[":id"].$delete({ param: { id } })),
    onSuccess: () => {
      notifications.show({ color: "teal", message: "User berhasil dihapus" });
      refresh();
    },
    onError: (e) => notifications.show({ color: "red", message: e.message }),
  });

  const impersonate = useMutation({
    mutationFn: (u: User) => unwrap(api.panel.impersonate[":id"].$post({ param: { id: u.id } })),
    onSuccess: (_res, u) => {
      qc.clear();
      notifications.show({ color: "teal", message: `Masuk sebagai ${u.name} (${roleLabel(u.role)})` });
      navigate("/app/leads");
    },
    onError: (e) => notifications.show({ color: "red", message: e.message }),
  });

  const confirmSuspend = (u: User) =>
    modals.openConfirmModal({
      title: u.suspended ? `Aktifkan ${u.email}?` : `Nonaktifkan ${u.email}?`,
      children: (
        <Text size="sm">
          {u.suspended
            ? "User bisa login kembali. Nomor WA perlu dihubungkan ulang bila terputus."
            : "User dikeluarkan dari semua sesi login dan semua nomor WA-nya diputus."}
        </Text>
      ),
      labels: { confirm: u.suspended ? "Aktifkan" : "Nonaktifkan", cancel: "Batal" },
      confirmProps: { color: u.suspended ? "teal" : "red" },
      onConfirm: () => patch.mutate({ id: u.id, json: { suspended: !u.suspended } }),
    });

  const confirmDelete = (u: User) =>
    modals.openConfirmModal({
      title: `Hapus user ${u.name}?`,
      children: (
        <Text size="sm">
          Akun <b>{u.email}</b> beserta semua sesi loginnya akan dihapus permanen. Nomor WA yang sebelumnya ditugaskan ke
          user ini akan dilepas kembali ke Owner & Manager.
        </Text>
      ),
      labels: { confirm: "Hapus Permanen", cancel: "Batal" },
      confirmProps: { color: "red" },
      onConfirm: () => removeUser.mutate(u.id),
    });

  const openEdit = (u: User) => {
    setEditUser(u);
    setEditForm({
      name: u.name,
      email: u.email,
      password: "",
      role: u.role,
    });
  };

  const renderUserMenu = (u: User, size: number, iconSize: number) => {
    if (!hasAnyAction(u)) return null;
    return (
      <Menu position="bottom-end">
        <Menu.Target>
          <ActionIcon variant="subtle" color="gray" size={size} aria-label={`Aksi untuk ${u.name}`}>
            <IconDots size={iconSize} aria-hidden="true" />
          </ActionIcon>
        </Menu.Target>
        <Menu.Dropdown>
          {canImpersonate(u) && (
            <Menu.Item
              leftSection={<IconLogin size={14} aria-hidden="true" />}
              onClick={() => impersonate.mutate(u)}
            >
              Masuk sebagai user ini
            </Menu.Item>
          )}
          {canEditUser(u) && (
            <Menu.Item leftSection={<IconPencil size={14} aria-hidden="true" />} onClick={() => openEdit(u)}>
              Edit user
            </Menu.Item>
          )}
          {canSuspendOrDelete(u) && (
            <Menu.Item
              color={u.suspended ? "teal" : "red"}
              leftSection={
                u.suspended ? (
                  <IconUserCheck size={14} aria-hidden="true" />
                ) : (
                  <IconBan size={14} aria-hidden="true" />
                )
              }
              onClick={() => confirmSuspend(u)}
            >
              {u.suspended ? "Aktifkan user" : "Nonaktifkan user"}
            </Menu.Item>
          )}
          {canSuspendOrDelete(u) && (
            <Menu.Item color="red" leftSection={<IconTrash size={14} aria-hidden="true" />} onClick={() => confirmDelete(u)}>
              Hapus user
            </Menu.Item>
          )}
        </Menu.Dropdown>
      </Menu>
    );
  };

  const e = stats.data?.engine;
  return (
    <Stack>
      <Group justify="space-between" align="center" wrap="wrap" gap="sm">
        <Title order={2}>Users</Title>
        <Button leftSection={<IconPlus size={16} aria-hidden="true" />} onClick={() => setCreateOpened(true)} mih={40}>
          {meIsOwner ? "Tambah User" : "Tambah CS"}
        </Button>
      </Group>

      <SimpleGrid cols={{ base: 2, md: 4 }} spacing="sm">
        <Stat label="Total user" value={stats.data?.users ?? "-"} />
        <Stat label="Nomor terhubung" value={stats.data ? `${stats.data.connected} / ${stats.data.numbers}` : "-"} />
        <Stat label="Sesi engine" value={e ? e.sessions : "offline"} />
        <Stat label="RAM engine (heap / sys)" value={e ? `${e.heapInuseMB.toFixed(0)} / ${e.sysMB.toFixed(0)} MB` : "-"} />
      </SimpleGrid>

      <Modal
        opened={createOpened}
        onClose={() => setCreateOpened(false)}
        title={meIsOwner ? "Tambah User Baru (Owner / Manager / CS)" : "Tambah Akun CS Baru"}
      >
        <form
          onSubmit={(ev) => {
            ev.preventDefault();
            create.mutate();
          }}
        >
          <Stack gap="sm">
            <TextInput
              label="Nama"
              placeholder="Nama lengkap"
              required
              value={form.name}
              onChange={(ev) => {
                const val = ev.target.value;
                setForm((f) => ({ ...f, name: val }));
              }}
            />
            <TextInput
              label="Email"
              placeholder="nama@bisnisanda.com"
              type="email"
              required
              value={form.email}
              onChange={(ev) => {
                const val = ev.target.value;
                setForm((f) => ({ ...f, email: val }));
              }}
            />
            <PasswordInput
              label="Password"
              placeholder="Minimal 8 karakter"
              required
              minLength={8}
              value={form.password}
              onChange={(ev) => {
                const val = ev.target.value;
                setForm((f) => ({ ...f, password: val }));
              }}
            />
            {meIsOwner ? (
              <Select
                label="Role"
                allowDeselect={false}
                data={OWNER_ROLE_OPTIONS}
                value={form.role}
                onChange={(v) => setForm((f) => ({ ...f, role: (v as Role) || "user" }))}
              />
            ) : (
              <Text size="xs" c="dimmed">
                Role otomatis: <b>CS</b>
              </Text>
            )}
            <Group justify="flex-end" mt="md">
              <Button variant="default" mih={40} onClick={() => setCreateOpened(false)}>
                Batal
              </Button>
              <Button type="submit" mih={40} loading={create.isPending}>
                Simpan User
              </Button>
            </Group>
          </Stack>
        </form>
      </Modal>

      <Modal opened={!!editUser} onClose={() => setEditUser(null)} title={`Edit User: ${editUser?.name}`}>
        <form
          onSubmit={(ev) => {
            ev.preventDefault();
            update.mutate();
          }}
        >
          <Stack gap="sm">
            <TextInput
              label="Nama"
              required
              value={editForm.name}
              onChange={(ev) => {
                const val = ev.target.value;
                setEditForm((f) => ({ ...f, name: val }));
              }}
            />
            <TextInput
              label="Email"
              type="email"
              required
              value={editForm.email}
              onChange={(ev) => {
                const val = ev.target.value;
                setEditForm((f) => ({ ...f, email: val }));
              }}
            />
            <PasswordInput
              label="Password Baru"
              placeholder="Kosongkan jika tidak ingin mengubah password"
              value={editForm.password}
              onChange={(ev) => {
                const val = ev.target.value;
                setEditForm((f) => ({ ...f, password: val }));
              }}
            />
            {meIsOwner && editUser && editUser.id !== me?.user.id && !editUser.isPrimaryOwner ? (
              <Select
                label="Role"
                allowDeselect={false}
                data={OWNER_ROLE_OPTIONS}
                value={editForm.role}
                onChange={(v) => setEditForm((f) => ({ ...f, role: (v as Role) || "user" }))}
              />
            ) : (
              <Text size="xs" c="dimmed">
                Role: <b>{roleLabel(editUser?.role)}</b>
                {editUser?.isPrimaryOwner ? " (Owner Utama)" : ""}
              </Text>
            )}
            <Group justify="flex-end" mt="md">
              <Button variant="default" mih={40} onClick={() => setEditUser(null)}>
                Batal
              </Button>
              <Button type="submit" mih={40} loading={update.isPending}>
                Simpan Perubahan
              </Button>
            </Group>
          </Stack>
        </form>
      </Modal>

      <TextInput
        placeholder="Cari email atau nama"
        aria-label="Cari user berdasarkan email atau nama"
        leftSection={<IconSearch size={16} aria-hidden="true" />}
        value={search}
        onChange={(ev) => {
          const val = ev.target.value;
          setSearch(val);
        }}
        w={{ base: "100%", sm: 360 }}
      />

      {users.isLoading && (
        <Card withBorder p="xl">
          <Center>
            <Stack align="center" gap="xs">
              <Loader size="sm" />
              <Text size="sm" c="dimmed">
                Memuat daftar user...
              </Text>
            </Stack>
          </Center>
        </Card>
      )}

      {users.isError && (
        <Card withBorder p="xl">
          <Center>
            <Stack align="center" gap="xs">
              <Text size="sm" c="red" ta="center">
                Gagal memuat daftar user: {(users.error as Error).message}
              </Text>
              <Button variant="default" size="xs" onClick={() => users.refetch()}>
                Coba lagi
              </Button>
            </Stack>
          </Center>
        </Card>
      )}

      {!users.isLoading && !users.isError && users.data?.length === 0 && (
        <Card withBorder p="xl">
          <Center>
            <Stack align="center" gap="xs">
              <Text size="sm" c="dimmed" ta="center">
                {q ? "Tidak ada user yang cocok dengan pencarian." : "Belum ada user terdaftar."}
              </Text>
              {q ? (
                <Button variant="default" size="xs" onClick={() => setSearch("")}>
                  Hapus pencarian
                </Button>
              ) : (
                <Button size="xs" onClick={() => setCreateOpened(true)}>
                  {meIsOwner ? "Tambah User" : "Tambah CS"}
                </Button>
              )}
            </Stack>
          </Center>
        </Card>
      )}

      {!users.isLoading && !users.isError && (users.data?.length ?? 0) > 0 && (
        <>
          <Stack gap="sm" hiddenFrom="sm">
            {users.data?.map((u) => (
              <Card key={u.id} withBorder p="sm" opacity={u.suspended ? 0.65 : 1}>
                <Group justify="space-between" align="flex-start" wrap="nowrap" gap="xs">
                  <div style={{ minWidth: 0 }}>
                    <Group gap={6} wrap="wrap">
                      <Text size="sm" fw={600} truncate>
                        {u.name}
                      </Text>
                      <Badge size="xs" color={roleColor(u.role)} variant="light">
                        {roleLabel(u.role)}
                      </Badge>
                      {u.isPrimaryOwner && (
                        <Badge size="xs" color="teal" variant="outline">
                          utama
                        </Badge>
                      )}
                      {u.suspended && (
                        <Badge size="xs" color="red" variant="light">
                          nonaktif
                        </Badge>
                      )}
                    </Group>
                    <Text size="xs" c="dimmed" truncate>
                      {u.email}
                    </Text>
                  </div>
                  {renderUserMenu(u, 44, 18)}
                </Group>
                <SimpleGrid cols={3} spacing="xs" mt="sm">
                  <div>
                    <Text size="xs" c="dimmed">
                      Nomor
                    </Text>
                    <Text size="sm" fw={600}>
                      {u.connected}/{u.numbers}
                    </Text>
                  </div>
                  <div>
                    <Text size="xs" c="dimmed">
                      Leads
                    </Text>
                    <Text size="sm" fw={600}>
                      {u.leads}
                    </Text>
                  </div>
                  <div>
                    <Text size="xs" c="dimmed">
                      CAPI
                    </Text>
                    <Text size="sm" fw={600}>
                      {u.capiSent}
                    </Text>
                  </div>
                </SimpleGrid>
                <Text size="xs" c="dimmed" mt="xs">
                  Daftar: {formatDate(new Date(u.createdAt))}
                </Text>
              </Card>
            ))}
          </Stack>

          <Card withBorder p={0} visibleFrom="sm">
            <Table.ScrollContainer minWidth={820}>
              <Table verticalSpacing="sm" highlightOnHover>
                <Table.Thead>
                  <Table.Tr>
                    <Table.Th>User</Table.Th>
                    <Table.Th>Nomor</Table.Th>
                    <Table.Th>Leads</Table.Th>
                    <Table.Th>CAPI terkirim</Table.Th>
                    <Table.Th>Daftar</Table.Th>
                    <Table.Th w={50} />
                  </Table.Tr>
                </Table.Thead>
                <Table.Tbody>
                  {users.data?.map((u) => (
                    <Table.Tr key={u.id} opacity={u.suspended ? 0.55 : 1}>
                      <Table.Td>
                        <Group gap={6}>
                          <Text size="sm" fw={600}>
                            {u.name}
                          </Text>
                          <Badge size="xs" color={roleColor(u.role)} variant="light">
                            {roleLabel(u.role)}
                          </Badge>
                          {u.isPrimaryOwner && (
                            <Badge size="xs" color="teal" variant="outline">
                              utama
                            </Badge>
                          )}
                          {u.suspended && (
                            <Badge size="xs" color="red" variant="light">
                              nonaktif
                            </Badge>
                          )}
                        </Group>
                        <Text size="xs" c="dimmed">
                          {u.email}
                        </Text>
                      </Table.Td>
                      <Table.Td>
                        <Text size="sm">
                          {u.connected}/{u.numbers} terhubung
                        </Text>
                      </Table.Td>
                      <Table.Td>{u.leads}</Table.Td>
                      <Table.Td>{u.capiSent}</Table.Td>
                      <Table.Td>
                        <Text size="sm">{formatDate(new Date(u.createdAt))}</Text>
                      </Table.Td>
                      <Table.Td>{renderUserMenu(u, 32, 16)}</Table.Td>
                    </Table.Tr>
                  ))}
                </Table.Tbody>
              </Table>
            </Table.ScrollContainer>
          </Card>
        </>
      )}
    </Stack>
  );
}
