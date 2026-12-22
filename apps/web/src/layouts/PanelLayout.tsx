import { AppShell, Burger, Button, Center, Group, Loader, NavLink, Text } from "@mantine/core";
import { useDisclosure } from "@mantine/hooks";
import { IconArrowLeft, IconUsers } from "@tabler/icons-react";
import { Link, Navigate, Outlet, useLocation } from "react-router";
import { useMe } from "../lib/queries";

export function PanelLayout() {
  const [opened, { toggle, close }] = useDisclosure();
  const { data, isLoading } = useMe();
  const { pathname } = useLocation();
  if (isLoading)
    return (
      <Center h="100vh">
        <Loader />
      </Center>
    );
  if (!data) return <Navigate to="/login" replace />;
  if (data.user.role !== "admin") return <Navigate to="/app/leads" replace />;

  return (
    <AppShell
      header={{ height: 56 }}
      navbar={{ width: 220, breakpoint: "sm", collapsed: { mobile: !opened } }}
      padding={{ base: "sm", sm: "md" }}
    >
      <AppShell.Header>
        <Group h="100%" px="md" justify="space-between" wrap="nowrap">
          <Group gap="xs" wrap="nowrap" style={{ minWidth: 0 }}>
            <Burger opened={opened} onClick={toggle} hiddenFrom="sm" size="sm" aria-label="Buka menu admin" />
            <Text fw={800} truncate>
              CTWA Tracker · Admin
            </Text>
          </Group>
          <Button
            component={Link}
            to="/app"
            variant="subtle"
            size="xs"
            leftSection={<IconArrowLeft size={14} aria-hidden="true" />}
            hiddenFrom="sm"
            mih={36}
          >
            App
          </Button>
        </Group>
      </AppShell.Header>
      <AppShell.Navbar p="xs">
        <NavLink
          component={Link}
          to="/panel/users"
          label="Users"
          leftSection={<IconUsers size={18} aria-hidden="true" />}
          active={pathname.startsWith("/panel/users")}
          onClick={close}
          py="sm"
        />
        <NavLink
          component={Link}
          to="/app"
          label="Kembali ke App"
          leftSection={<IconArrowLeft size={18} aria-hidden="true" />}
          onClick={close}
          py="sm"
        />
      </AppShell.Navbar>
      <AppShell.Main>
        <Outlet />
      </AppShell.Main>
    </AppShell>
  );
}
