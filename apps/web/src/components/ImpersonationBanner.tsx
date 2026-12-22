import { Alert, Button, Group, Text } from "@mantine/core";
import { notifications } from "@mantine/notifications";
import { IconArrowBackUp } from "@tabler/icons-react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useNavigate } from "react-router";
import { api, unwrap } from "../lib/api";
import { useMe } from "../lib/queries";
import { roleLabel } from "../lib/roles";

export function ImpersonationBanner() {
  const { data } = useMe();
  const qc = useQueryClient();
  const navigate = useNavigate();

  const stop = useMutation({
    mutationFn: () => unwrap(api.me["stop-impersonate"].$post()),
    onSuccess: async () => {
      qc.clear();
      notifications.show({ color: "teal", message: "Kembali ke akun Owner" });
      navigate("/panel/users");
    },
    onError: (e) => notifications.show({ color: "red", message: e.message }),
  });

  if (!data?.impersonating) return null;

  return (
    <Alert color="yellow" variant="light" py="xs" px="md" mb="sm" radius="md">
      <Group justify="space-between" align="center" wrap="wrap" gap="xs">
        <Text size="sm" fw={500}>
          Mode akses akun:{" "}
          <Text span fw={700}>
            {data.user.name}
          </Text>{" "}
          ({roleLabel(data.user.role)})
        </Text>
        <Button
          size="xs"
          color="dark"
          variant="filled"
          mih={36}
          leftSection={<IconArrowBackUp size={14} aria-hidden="true" />}
          loading={stop.isPending}
          onClick={() => stop.mutate()}
        >
          Kembali ke Owner
        </Button>
      </Group>
    </Alert>
  );
}
