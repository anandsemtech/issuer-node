import { App, Button, Card, Divider, Flex, Form, Input, Space, Tabs, Typography } from "antd";
import { useCallback, useEffect, useMemo, useState } from "react";
import { useParams } from "react-router-dom";

import { getIdentity, updateIdentityDisplayName } from "src/adapters/api/identities";
import { getKeys } from "src/adapters/api/keys";
import { IdentityDetailsFormData } from "src/adapters/parsers/view";
import EditIcon from "src/assets/icons/edit-02.svg?react";
import { IdentityAuthCredentials } from "src/components/identities/IdentityAuthCredentials";
import { KeysTable } from "src/components/keys/KeysTable";
import { Detail } from "src/components/shared/Detail";
import { EditModal } from "src/components/shared/EditModal";
import { ErrorResult } from "src/components/shared/ErrorResult";
import { LoadingResult } from "src/components/shared/LoadingResult";
import { SiderLayoutContent } from "src/components/shared/SiderLayoutContent";
import { useEnvContext } from "src/contexts/Env";
import { useIdentityContext } from "src/contexts/Identity";
import { AppError, IdentityDetails } from "src/domain";
import { AsyncTask, hasAsyncTaskFailed, isAsyncTaskStarting } from "src/utils/async";
import { isAbortedError, makeRequestAbortable } from "src/utils/browser";
import { IDENTITY_DETAILS, SAVE, VALUE_REQUIRED } from "src/utils/constants";
import { formatIdentifier } from "src/utils/forms";
import { compressedSecp256k1ToEthereumAddress } from "src/utils/ethereum";

export function Identity() {
  const env = useEnvContext();
  const { fetchIdentities } = useIdentityContext();
  const [identity, setIdentity] = useState<AsyncTask<IdentityDetails, AppError>>({
    status: "pending",
  });
  const [keys, setKeys] = useState<Array<{ publicKey: string; type: string }>>([]);

  const [isEditModalOpen, setIsEditModalOpen] = useState(false);

  const { message } = App.useApp();
  const [form] = Form.useForm<IdentityDetailsFormData>();

  const { identityID: identifier } = useParams();

  const fetchIdentity = useCallback(
    async (signal?: AbortSignal) => {
      if (identifier) {
        setIdentity({ status: "loading" });

        const response = await getIdentity({
          env,
          identifier,
          signal,
        });

        if (response.success) {
          setIdentity({ data: response.data, status: "successful" });

          const keysResponse = await getKeys({
            env,
            identifier,
            params: {
              maxResults: 50,
              page: 1,
            },
            signal,
          });

          if (keysResponse.success) {
            setKeys(
              keysResponse.data.items.successful.map((key) => ({
                publicKey: key.publicKey,
                type: key.keyType,
              }))
            );
          } else if (!isAbortedError(keysResponse.error)) {
            setKeys([]);
          }
        } else if (!isAbortedError(response.error)) {
          setIdentity({ error: response.error, status: "failed" });
        }
      }
    },
    [env, identifier]
  );

  useEffect(() => {
    const { aborter } = makeRequestAbortable(fetchIdentity);

    return aborter;
  }, [fetchIdentity]);

  const secp256k1PublicKey = useMemo(() => {
    const secpKey = keys.find((key) => key.type === "secp256k1");
    return secpKey?.publicKey ?? null;
  }, [keys]);

  const fundingAddress = useMemo(() => {
    if (!secp256k1PublicKey) {
      return null;
    }

    return compressedSecp256k1ToEthereumAddress(secp256k1PublicKey);
  }, [secp256k1PublicKey]);

  if (!identifier) {
    return <ErrorResult error="No identifier provided." />;
  }

  const handleEdit = (values: { displayName: string }) => {
    const { displayName } = values;
    void updateIdentityDisplayName({
      displayName,
      env,
      identifier,
    }).then((response) => {
      if (response.success) {
        void fetchIdentity().then(() => {
          setIsEditModalOpen(false);
          void fetchIdentities();
          void message.success("Identity edited successfully");
        });
      } else {
        void message.error(response.error.message);
      }
    });
  };

  return (
    <SiderLayoutContent
      description="View identity details and edit name"
      showBackButton
      showDivider
      title={IDENTITY_DETAILS}
    >
      {(() => {
        if (hasAsyncTaskFailed(identity)) {
          return (
            <Card className="centered">
              <ErrorResult
                error={[
                  "An error occurred while downloading an identity from the API:",
                  identity.error.message,
                ].join("\n")}
              />
            </Card>
          );
        }

        if (isAsyncTaskStarting(identity)) {
          return (
            <Card className="centered">
              <LoadingResult />
            </Card>
          );
        }

        const [, method = "", blockchain = "", network = ""] = identifier.split(":");
        const isEthIdentity = identity.data.keyType === "ETH";

        return (
          <>
            <Card
              className="centered"
              title={
                <Flex align="center" gap={8} justify="space-between">
                  <Typography.Text
                    style={{
                      fontWeight: 600,
                      overflow: "hidden",
                      textOverflow: "ellipsis",
                      whiteSpace: "nowrap",
                    }}
                  >
                    {identity.data.displayName}
                  </Typography.Text>
                  <Flex gap={8}>
                    <Button
                      icon={<EditIcon />}
                      onClick={() => setIsEditModalOpen(true)}
                      style={{ flexShrink: 0 }}
                      type="text"
                    />
                  </Flex>
                </Flex>
              }
            >
              <Card className="background-grey">
                <Space direction="vertical">
                  <Detail
                    copyable
                    copyableText={identifier}
                    label="Identifier"
                    text={formatIdentifier(identifier)}
                  />

                  <Detail label="Method" text={method} />

                  <Detail label="Blockchain" text={blockchain} />

                  <Detail label="Network" text={network} />

                  <Detail label="Type" text={identity.data.keyType} />

                  {isEthIdentity && secp256k1PublicKey ? (
                    <Detail
                      copyable
                      copyableText={secp256k1PublicKey}
                      label="Issuer public key"
                      text={secp256k1PublicKey}
                    />
                  ) : null}

                  {isEthIdentity && fundingAddress ? (
                    <Detail
                      copyable
                      copyableText={fundingAddress}
                      label="Funding address"
                      text={fundingAddress}
                    />
                  ) : null}
                  
                </Space>
              </Card>
            </Card>

            <Divider />

            <Flex justify="center" style={{ margin: "0 auto", width: "100%" }}>
              {identity.data.authCredentialsIDs.length ? (
                <Tabs
                  items={[
                    { children: <KeysTable />, key: "keys", label: "Keys" },
                    {
                      children: (
                        <IdentityAuthCredentials
                          identityID={identifier}
                          IDs={identity.data.authCredentialsIDs}
                        />
                      ),
                      key: "credentials",
                      label: "Auth credentials",
                    },
                  ]}
                  style={{ width: "100%" }}
                />
              ) : (
                <KeysTable />
              )}
            </Flex>

            <EditModal
              onClose={() => setIsEditModalOpen(false)}
              open={isEditModalOpen}
              title="Edit identity"
            >
              <Form
                form={form}
                initialValues={{ displayName: identity.data.displayName }}
                layout="vertical"
                onFinish={handleEdit}
              >
                <Form.Item
                  name="displayName"
                  rules={[
                    { message: VALUE_REQUIRED, required: true },
                    { max: 60, message: "Name cannot be longer than 60 characters" },
                  ]}
                >
                  <Input placeholder="Enter name" />
                </Form.Item>

                <Divider />

                <Flex justify="flex-end">
                  <Button htmlType="submit" type="primary">
                    {SAVE}
                  </Button>
                </Flex>
              </Form>
            </EditModal>
          </>
        );
      })()}
    </SiderLayoutContent>
  );
}