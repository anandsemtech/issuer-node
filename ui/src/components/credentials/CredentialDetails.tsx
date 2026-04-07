import { Alert, Button, Card, Col, Grid, Row, Space, Typography } from "antd";
import { useCallback, useEffect, useMemo, useState } from "react";
import { generatePath, useNavigate, useParams } from "react-router-dom";

import { getCredential, getIssuedMessages } from "src/adapters/api/credentials";
import { getJsonSchemaFromUrl } from "src/adapters/jsonSchemas";
import { buildAppError, credentialSubjectValueErrorToString } from "src/adapters/parsers";
import { getAttributeValueParser } from "src/adapters/parsers/jsonSchemas";
import IconTrash from "src/assets/icons/trash-01.svg?react";
import IconClose from "src/assets/icons/x.svg?react";
import { ObjectAttributeValueTree } from "src/components/credentials/ObjectAttributeValueTree";
import { CredentialDeleteModal } from "src/components/shared/CredentialDeleteModal";
import { CredentialRevokeModal } from "src/components/shared/CredentialRevokeModal";
import { Detail } from "src/components/shared/Detail";
import { ErrorResult } from "src/components/shared/ErrorResult";
import { LoadingResult } from "src/components/shared/LoadingResult";
import { SiderLayoutContent } from "src/components/shared/SiderLayoutContent";
import { useEnvContext } from "src/contexts/Env";
import { useIdentityContext } from "src/contexts/Identity";
import {
  AppError,
  Credential,
  IssuedMessage,
  ObjectAttributeValue,
  PlainCredential,
} from "src/domain";
import { ROUTES } from "src/routes";
import {
  AsyncTask,
  hasAsyncTaskFailed,
  isAsyncTaskDataAvailable,
  isAsyncTaskStarting,
} from "src/utils/async";
import { isAbortedError, makeRequestAbortable } from "src/utils/browser";
import { CREDENTIALS_TABS, DELETE, REVOKE } from "src/utils/constants";
import { formatDate } from "src/utils/forms";
import { extractCredentialSubjectAttribute } from "src/utils/jsonSchemas";

type IssuedMessagesState =
  | AsyncTask<[IssuedMessage, IssuedMessage], AppError>
  | { status: "waitingForPublication" };

function isWaitingForPublicationError(error: AppError): boolean {
  const msg = String(error.message ?? "").toLowerCase();

  return (
    msg.includes("state must be published before fetching mtp type credentials") ||
    msg.includes("credential requires issuer state to be published") ||
    (msg.includes("409") && msg.includes("state")) ||
    (msg.includes("409") && msg.includes("mtp"))
  );
}

function hasIssuedMessagesFailed(
  task: IssuedMessagesState
): task is { status: "failed"; error: AppError } {
  return task.status === "failed";
}

function isIssuedMessagesLoading(task: IssuedMessagesState): boolean {
  return task.status === "pending" || task.status === "loading";
}

function isIssuedMessagesDataAvailable(
  task: IssuedMessagesState
): task is { status: "successful"; data: [IssuedMessage, IssuedMessage] } {
  return task.status === "successful";
}

function isIssuedMessagesWaiting(
  task: IssuedMessagesState
): task is { status: "waitingForPublication" } {
  return task.status === "waitingForPublication";
}

export function CredentialDetails() {
  const navigate = useNavigate();
  const { credentialID } = useParams();

  const { sm } = Grid.useBreakpoint();

  const env = useEnvContext();
  const { identifier } = useIdentityContext();

  const [credentialSubjectValue, setCredentialSubjectValue] = useState<
    AsyncTask<ObjectAttributeValue, AppError>
  >({
    status: "pending",
  });

  const [credential, setCredential] = useState<AsyncTask<Credential, AppError>>({
    status: "pending",
  });

  const [issuedMessages, setIssuedMessages] = useState<IssuedMessagesState>({
    status: "pending",
  });

  const [showDeleteModal, setShowDeleteModal] = useState<boolean>(false);
  const [showRevokeModal, setShowRevokeModal] = useState<boolean>(false);

  const fetchJsonSchemaFromUrl = useCallback(
    ({ credential }: { credential: PlainCredential }): void => {
      setCredentialSubjectValue({ status: "loading" });

      void getJsonSchemaFromUrl({ env, url: credential.schemaUrl }).then((response) => {
        if (response.success) {
          const [jsonSchema] = response.data;
          const credentialSubjectAttribute = extractCredentialSubjectAttribute(jsonSchema);

          if (credentialSubjectAttribute) {
            const parsedCredentialSubject = getAttributeValueParser(
              credentialSubjectAttribute
            ).safeParse(credential.credentialSubject);

            if (parsedCredentialSubject.success) {
              if (parsedCredentialSubject.data.type === "object") {
                setCredentialSubjectValue({
                  data: parsedCredentialSubject.data,
                  status: "successful",
                });
              } else {
                setCredentialSubjectValue({
                  error: buildAppError(
                    `The type "${parsedCredentialSubject.data.type}" is not a valid type for the attribute "credentialSubject".`
                  ),
                  status: "failed",
                });
              }
            } else {
              setCredentialSubjectValue({
                error: buildAppError(parsedCredentialSubject.error),
                status: "failed",
              });
            }
          } else {
            setCredentialSubjectValue({
              error: buildAppError(
                `Could not find the attribute "credentialSubject" in the object's schema.`
              ),
              status: "failed",
            });
          }
        } else {
          setCredentialSubjectValue({
            error: response.error,
            status: "failed",
          });
        }
      });
    },
    [env]
  );

  const fetchCredentialIssuedMessages = useCallback(
    (signal?: AbortSignal) => {
      if (!credentialID) return;

      setIssuedMessages((current) =>
        current.status === "successful" ? current : { status: "loading" }
      );

      void getIssuedMessages({ credentialID, env, identifier, signal }).then((response) => {
        if (response.success) {
          setIssuedMessages({ data: response.data, status: "successful" });
          return;
        }

        if (isAbortedError(response.error)) {
          return;
        }

        if (isWaitingForPublicationError(response.error)) {
          setIssuedMessages({ status: "waitingForPublication" });
          return;
        }

        setIssuedMessages({ error: response.error, status: "failed" });
      });
    },
    [credentialID, env, identifier]
  );

  const fetchCredential = useCallback(
    async (signal?: AbortSignal) => {
      if (!credentialID) return;

      setCredential({ status: "loading" });

      const response = await getCredential({
        credentialID,
        env,
        identifier,
        signal,
      });

      if (response.success) {
        setCredential({ data: response.data, status: "successful" });

        if (response.data.type === "plain") {
          fetchJsonSchemaFromUrl({ credential: response.data.data });
        }

        fetchCredentialIssuedMessages(signal);
      } else if (!isAbortedError(response.error)) {
        setCredential({ error: response.error, status: "failed" });
      }
    },
    [credentialID, env, identifier, fetchCredentialIssuedMessages, fetchJsonSchemaFromUrl]
  );

  useEffect(() => {
    if (!credentialID) return;

    const { aborter } = makeRequestAbortable(fetchCredential);
    return aborter;
  }, [credentialID, fetchCredential]);

  useEffect(() => {
    if (!credentialID) return;
    if (!isIssuedMessagesWaiting(issuedMessages)) return;

    const controller = new AbortController();

    const timer = window.setTimeout(() => {
      fetchCredentialIssuedMessages(controller.signal);
    }, 5000);

    return () => {
      controller.abort();
      window.clearTimeout(timer);
    };
  }, [credentialID, issuedMessages, fetchCredentialIssuedMessages]);

  const loading = useMemo(
    () =>
      isAsyncTaskStarting(credential) ||
      (isAsyncTaskDataAvailable(credential) &&
        credential.data.type === "plain" &&
        isAsyncTaskStarting(credentialSubjectValue)) ||
      isIssuedMessagesLoading(issuedMessages),
    [credential, credentialSubjectValue, issuedMessages]
  );

  return (
    <SiderLayoutContent
      description="View credential details, attribute values and revoke credentials."
      showBackButton
      showDivider
      title="Credential details"
    >
      {(() => {
        if (hasAsyncTaskFailed(credential)) {
          return (
            <Card className="centered">
              <ErrorResult
                error={[
                  "An error occurred while downloading or parsing the credential from the API:",
                  credential.error.message,
                ].join("\n")}
              />
            </Card>
          );
        }

        if (hasIssuedMessagesFailed(issuedMessages)) {
          return (
            <Card className="centered">
              <ErrorResult error={issuedMessages.error.message} />
            </Card>
          );
        }

        if (hasAsyncTaskFailed(credentialSubjectValue)) {
          return (
            <Card className="centered">
              <ErrorResult
                error={credentialSubjectValueErrorToString(credentialSubjectValue.error)}
              />
            </Card>
          );
        }

        if (loading) {
          return (
            <Card className="centered">
              <LoadingResult />
            </Card>
          );
        }

        if (!isAsyncTaskDataAvailable(credential)) {
          return (
            <Card className="centered">
              <LoadingResult />
            </Card>
          );
        }

        const {
          credentialStatus,
          expirationDate,
          issuanceDate,
          proofTypes,
          revoked,
          schemaHash,
          schemaType,
        } = credential.data.data;

        const universalLinkResponse = isIssuedMessagesDataAvailable(issuedMessages)
          ? issuedMessages.data[0]
          : null;

        const deepLinkResponse = isIssuedMessagesDataAvailable(issuedMessages)
          ? issuedMessages.data[1]
          : null;

        return (
          <Card
            className="centered"
            extra={
              <Row gutter={[0, 8]} justify="end">
                <Col>
                  <Button
                    danger
                    disabled={revoked}
                    icon={<IconClose />}
                    onClick={() => setShowRevokeModal(true)}
                    type="text"
                  >
                    {sm && REVOKE}
                  </Button>
                </Col>

                <Col>
                  <Button
                    danger
                    icon={<IconTrash />}
                    onClick={() => setShowDeleteModal(true)}
                    type="text"
                  >
                    {sm && DELETE}
                  </Button>
                </Col>
              </Row>
            }
            title={schemaType}
          >
            <Space direction="vertical" size="large" style={{ width: "100%" }}>
              {isIssuedMessagesWaiting(issuedMessages) && (
                <Alert
                  message="Credential issued"
                  description="Issuer state is still being published. The credential offer links will appear automatically once publication completes."
                  showIcon
                  type="info"
                />
              )}

              <Card className="background-grey">
                <Space direction="vertical">
                  <Typography.Text type="secondary">CREDENTIAL DETAILS</Typography.Text>

                  <Detail label="Proof type" text={proofTypes.join(", ")} />

                  <Detail label="Creation date" text={formatDate(issuanceDate)} />

                  <Detail
                    label="Credential expiration date"
                    text={expirationDate ? formatDate(expirationDate) : "-"}
                  />

                  <Detail
                    label="Revocation nonce"
                    text={credentialStatus.revocationNonce.toString()}
                  />

                  <Detail label="Credential status type" text={credentialStatus.type} />

                  <Detail
                    label="Refresh Service"
                    text={
                      credential.data.type === "plain"
                        ? credential.data.data.refreshService
                          ? credential.data.data.refreshService.id
                          : "-"
                        : "(encrypted)"
                    }
                  />

                  <Detail
                    copyable={
                      !!(credential.data.type === "plain" && credential.data.data.displayMethod)
                    }
                    label="Display Method"
                    text={
                      credential.data.type === "plain"
                        ? credential.data.data.displayMethod
                          ? credential.data.data.displayMethod.id
                          : "-"
                        : "(encrypted)"
                    }
                  />

                  <Detail
                    copyable={credential.data.type === "plain"}
                    ellipsisPosition={5}
                    label="Issued to identifier"
                    text={
                      credential.data.type === "plain"
                        ? credential.data.data.userID
                        : "(encrypted)"
                    }
                  />

                  <Detail copyable label="Schema hash" text={schemaHash} />

                  <Detail
                    copyable={!!universalLinkResponse}
                    downloadLink={!!universalLinkResponse}
                    href={universalLinkResponse?.universalLink}
                    label="Universal link"
                    text={
                      universalLinkResponse?.universalLink ??
                      "Waiting for issuer state publication..."
                    }
                  />

                  <Detail
                    copyable={!!deepLinkResponse}
                    downloadLink={!!deepLinkResponse}
                    href={deepLinkResponse?.universalLink}
                    label="Deep link"
                    text={
                      deepLinkResponse?.universalLink ??
                      "Waiting for issuer state publication..."
                    }
                  />
                </Space>
              </Card>

              <Card className="background-grey">
                <Space direction="vertical" size="middle">
                  <Typography.Text type="secondary">ATTRIBUTES</Typography.Text>

                  {credential.data.type === "encrypted" && (
                    <Typography.Text type="secondary">
                      Attribute values are hidden because the credential data is encrypted
                    </Typography.Text>
                  )}

                  {isAsyncTaskDataAvailable(credentialSubjectValue) && (
                    <ObjectAttributeValueTree
                      attributeValue={credentialSubjectValue.data}
                      className="background-grey"
                    />
                  )}
                </Space>
              </Card>
            </Space>
          </Card>
        );
      })()}

      {isAsyncTaskDataAvailable(credential) && showDeleteModal && (
        <CredentialDeleteModal
          credential={credential.data}
          onClose={() => setShowDeleteModal(false)}
          onDelete={() =>
            navigate(
              generatePath(ROUTES.credentials.path, {
                tabID: CREDENTIALS_TABS[0].tabID,
              })
            )
          }
        />
      )}

      {isAsyncTaskDataAvailable(credential) && showRevokeModal && (
        <CredentialRevokeModal
          credential={credential.data}
          onClose={() => setShowRevokeModal(false)}
          onRevoke={() => void fetchCredential()}
        />
      )}
    </SiderLayoutContent>
  );
}