import { App, Card, Space } from "antd";
import { useCallback, useEffect, useState } from "react";
import { generatePath, useNavigate, useSearchParams } from "react-router-dom";

import { createCredential, createLink } from "src/adapters/api/credentials";
import { getIdentity } from "src/adapters/api/identities";
import { publishState } from "src/adapters/api/issuer-state";
import { notifyParseError } from "src/adapters/parsers";
import {
  CredentialDirectIssuance,
  CredentialFormInput,
  CredentialLinkIssuance,
  IssueCredentialFormData,
  credentialFormParser,
  serializeCredentialIssuance,
  serializeCredentialLinkIssuance,
} from "src/adapters/parsers/view";
import { IssuanceMethodForm } from "src/components/credentials/IssuanceMethodForm";
import { IssueCredentialForm } from "src/components/credentials/IssueCredentialForm";
import { Summary } from "src/components/credentials/Summary";
import { SiderLayoutContent } from "src/components/shared/SiderLayoutContent";
import { useEnvContext } from "src/contexts/Env";
import { useIdentityContext } from "src/contexts/Identity";
import { useIssuerStateContext } from "src/contexts/IssuerState";
import { ApiSchema, IdentityType, JsonSchema, ProofType } from "src/domain";
import { ROUTES } from "src/routes";
import { AsyncTask, isAsyncTaskDataAvailable } from "src/utils/async";
import { DID_SEARCH_PARAM, ISSUE_CREDENTIAL, SCHEMA_SEARCH_PARAM } from "src/utils/constants";
import {
  extractCredentialSubjectAttribute,
  extractCredentialSubjectAttributeWithoutId,
} from "src/utils/jsonSchemas";

type Step = "issuanceMethod" | "issueCredential" | "summary";

const defaultCredentialFormInput: CredentialFormInput = {
  issuanceMethod: {
    type: "directIssue",
  },
  issueCredential: {
    credentialStatusType: null,
    displayMethod: { enabled: false, type: "", url: null },
    proofTypes: [
                  ProofType.BJJSignature2021,
                  ProofType.Iden3SparseMerkleTreeProof,
                ],
    refreshService: { enabled: false, url: "" },
  },
};

export function IssueCredential() {
  const env = useEnvContext();
  const { identifier } = useIdentityContext();
  const { notifyChange } = useIssuerStateContext();

  const navigate = useNavigate();
  const { message } = App.useApp();
  const [searchParams] = useSearchParams();

  const schemaID = searchParams.get(SCHEMA_SEARCH_PARAM) || undefined;
  const did = searchParams.get(DID_SEARCH_PARAM) || undefined;

  const [linkID, setLinkID] = useState<AsyncTask<string, null>>({ status: "pending" });
  const [step, setStep] = useState<Step>(did ? "issueCredential" : "issuanceMethod");
  const [issuerKeyType, setIssuerKeyType] = useState<AsyncTask<IdentityType, null>>({
    status: "pending",
  });

  const [credentialFormInput, setCredentialFormInput] = useState<CredentialFormInput>(
    defaultCredentialFormInput.issuanceMethod.type === "directIssue"
      ? {
          ...defaultCredentialFormInput,
          issuanceMethod: { ...defaultCredentialFormInput.issuanceMethod, did },
          issueCredential: {
            ...defaultCredentialFormInput.issueCredential,
            proofTypes: [
                          ProofType.BJJSignature2021,
                          ProofType.Iden3SparseMerkleTreeProof,
                        ],
            schemaID,
          },
        }
      : {
          ...defaultCredentialFormInput,
          issueCredential: {
            ...defaultCredentialFormInput.issueCredential,
            proofTypes: [
                          ProofType.BJJSignature2021,
                          ProofType.Iden3SparseMerkleTreeProof,
                        ],
            schemaID,
          },
        }
  );

  const [isLoading, setIsLoading] = useState<boolean>(false);

  const isEthIssuer =
    isAsyncTaskDataAvailable(issuerKeyType) && issuerKeyType.data === IdentityType.ETH;

  const onChangeDid = (did?: string) => {
    const search = new URLSearchParams(searchParams);

    if (did) {
      search.set(DID_SEARCH_PARAM, did);
    } else {
      search.delete(DID_SEARCH_PARAM);
    }

    navigate(
      {
        pathname: generatePath(ROUTES.issueCredential.path),
        search: search.toString(),
      },
      { replace: true }
    );
  };

  const onSelectApiSchema = useCallback(
    (schema: ApiSchema) => {
      const search = new URLSearchParams(searchParams);

      search.set(SCHEMA_SEARCH_PARAM, schema.id);

      navigate(
        {
          pathname: generatePath(ROUTES.issueCredential.path),
          search: search.toString(),
        },
        { replace: true }
      );
    },
    [navigate, searchParams]
  );

  const createCredentialLink = async ({
    credentialLinkIssuance,
    jsonSchema,
  }: {
    credentialLinkIssuance: CredentialLinkIssuance;
    jsonSchema: JsonSchema;
  }) => {
    const credentialSubjectAttributeWithoutId =
      extractCredentialSubjectAttributeWithoutId(jsonSchema);

    if (schemaID && credentialSubjectAttributeWithoutId) {
      setIsLoading(true);

      const serializedCredentialForm = serializeCredentialLinkIssuance({
        attribute: credentialSubjectAttributeWithoutId,
        issueCredential: credentialLinkIssuance,
        schemaID,
      });

      if (serializedCredentialForm.success) {
        const response = await createLink({
          env,
          identifier,
          payload: serializedCredentialForm.data,
        });

        if (response.success) {
          setLinkID({ data: response.data.id, status: "successful" });
          setStep("summary");
          void message.success("Credential link created");
        } else {
          setLinkID({ error: null, status: "failed" });
          void message.error(response.error.message);
        }
      } else {
        void notifyParseError(serializedCredentialForm.error);
      }

      setIsLoading(false);
    }
  };

  const issueCredential = async ({
    apiSchema,
    credentialIssuance,
    jsonSchema,
  }: {
    apiSchema: ApiSchema;
    credentialIssuance: CredentialDirectIssuance;
    jsonSchema: JsonSchema;
  }) => {
    const credentialSubjectAttribute = extractCredentialSubjectAttribute(jsonSchema);

    if (credentialSubjectAttribute) {
      setIsLoading(true);

      const serializedCredentialForm = serializeCredentialIssuance({
        attribute: credentialSubjectAttribute,
        credentialSchema: apiSchema.url,
        issueCredential: credentialIssuance,
        type: apiSchema.type,
      });

      if (serializedCredentialForm.success) {
        const response = await createCredential({
          env,
          identifier,
          payload: serializedCredentialForm.data,
        });

        if (response.success) {
          const shouldPublish = credentialIssuance.mtProof || isEthIssuer;

          if (shouldPublish) {
            const publishResponse = await publishState({
              env,
              identifier,
            });

            void notifyChange("credential");

            navigate(
              generatePath(ROUTES.credentialDetails.path, {
                credentialID: response.data.id,
              })
            );

            if (publishResponse.success) {
              void message.success(
                "Credential issued. Issuer state publication started. Offer links will appear once publication completes."
              );
            } else {
              void message.warning(
                [
                  "Credential issued, but issuer state publication could not be started.",
                  "The credential details page may keep showing waiting for publication until this is resolved.",
                  publishResponse.error.message,
                ].join(" ")
              );
            }
          } else {
            navigate(
              generatePath(ROUTES.credentialDetails.path, {
                credentialID: response.data.id,
              })
            );

            void message.success("Credential issued");
          }
        } else {
          void message.error(response.error.message);
        }
      } else {
        void notifyParseError(serializedCredentialForm.error);
      }

      setIsLoading(false);
    }
  };

  useEffect(() => {
    let ignore = false;

    async function fetchIssuerKeyType() {
      const response = await getIdentity({
        env,
        identifier,
      });

      if (!ignore) {
        if (response.success) {
          setIssuerKeyType({
            data: response.data.keyType,
            status: "successful",
          });
        } else {
          setIssuerKeyType({ error: null, status: "failed" });
        }
      }
    }

    if (identifier) {
      void fetchIssuerKeyType();
    }

    return () => {
      ignore = true;
    };
  }, [env, identifier]);

  useEffect(() => {
    if (schemaID) {
      setCredentialFormInput((currentCredentialFormInput) => ({
        ...currentCredentialFormInput,
        issueCredential: {
          ...currentCredentialFormInput.issueCredential,
          schemaID,
        },
      }));
    }
  }, [schemaID]);

  useEffect(() => {
    if (isEthIssuer) {
      setCredentialFormInput((current) => ({
        ...current,
        issueCredential: {
          ...current.issueCredential,
          proofTypes: [
                        ProofType.BJJSignature2021,
                        ProofType.Iden3SparseMerkleTreeProof,
                      ],
        },
      }));
    }
  }, [isEthIssuer]);

  return (
    <SiderLayoutContent
      description="A credential is issued with assigned attribute values and can be issued directly to identifier or as a credential link containing a QR code."
      showBackButton
      showDivider
      title={ISSUE_CREDENTIAL}
    >
      {(() => {
        switch (step) {
          case "issuanceMethod":
            return (
              <IssuanceMethodForm
                initialValues={credentialFormInput.issuanceMethod}
                onChangeDid={onChangeDid}
                onSubmit={(values) => {
                  setCredentialFormInput({ ...credentialFormInput, issuanceMethod: values });
                  setStep("issueCredential");
                }}
              />
            );

          case "issueCredential":
            return (
              <Card className="issue-credential-card" title="Credential details">
                <Space direction="vertical">
                  <IssueCredentialForm
                    did={did}
                    initialValues={credentialFormInput.issueCredential}
                    isEthIssuer={isEthIssuer}
                    isLoading={isLoading}
                    onBack={() => {
                      setStep("issuanceMethod");
                    }}
                    onSelectApiSchema={onSelectApiSchema}
                    onSubmit={({
                      apiSchema,
                      jsonSchema,
                      values,
                    }: {
                      apiSchema: ApiSchema;
                      jsonSchema: JsonSchema;
                      values: IssueCredentialFormData;
                    }) => {
                      const safeValues = isEthIssuer
                        ? {
                            ...values,
                            proofTypes: [
                                          ProofType.BJJSignature2021,
                                          ProofType.Iden3SparseMerkleTreeProof,
                                        ],
                          }
                        : values;

                      const newCredentialFormInput: CredentialFormInput = {
                        ...credentialFormInput,
                        issueCredential: safeValues,
                      };

                      setCredentialFormInput(newCredentialFormInput);

                      const parsedForm = credentialFormParser.safeParse(newCredentialFormInput);

                      if (parsedForm.success) {
                        if (parsedForm.data.type === "credentialLink") {
                          void createCredentialLink({
                            credentialLinkIssuance: parsedForm.data,
                            jsonSchema,
                          });
                        } else {
                          void issueCredential({
                            apiSchema,
                            credentialIssuance: parsedForm.data,
                            jsonSchema,
                          });
                        }
                      } else {
                        void notifyParseError(parsedForm.error);
                      }
                    }}
                    type={credentialFormInput.issuanceMethod.type}
                  />
                </Space>
              </Card>
            );

          case "summary":
            return isAsyncTaskDataAvailable(linkID) && <Summary linkID={linkID.data} />;
        }
      })()}
    </SiderLayoutContent>
  );
}