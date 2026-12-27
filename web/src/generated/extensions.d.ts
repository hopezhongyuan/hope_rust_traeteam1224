/*
 * 本文件由 `pnpm gen:api`（openapi-typescript）从 docs/baseline/BL-1/B2B-OpenAPI.json 自动生成。
 * 禁止手改：任何调整必须通过契约变更 + 重新生成完成（冻结决议 D-08）。
 */

/**
 * 操作级 x- 扩展索引（D-08）：按 operationId 保留 x-access / x-permission /
 * x-alternative-permission / x-rules。类型级字面量，运行时零成本。
 */
export type OperationExtensions = {
  readonly "deleteAddressesId": {
    readonly access: "buyer";
    readonly permission: "buyer.deleteAddressesId";
    readonly rules: readonly [];
  };
  readonly "deleteCartLinesId": {
    readonly access: "buyer";
    readonly permission: "buyer.deleteCartLinesId";
    readonly rules: readonly [];
  };
  readonly "getAddresses": {
    readonly access: "buyer";
    readonly permission: "buyer.getAddresses";
    readonly rules: readonly [];
  };
  readonly "getAdminApplications": {
    readonly access: "admin:review";
    readonly permission: "admin:review.getAdminApplications";
    readonly rules: readonly [];
  };
  readonly "getAdminApplicationsId": {
    readonly access: "admin:review";
    readonly permission: "admin:review.getAdminApplicationsId";
    readonly rules: readonly [];
  };
  readonly "getAdminApprovals": {
    readonly access: "admin:finance";
    readonly permission: "admin:finance.getAdminApprovals";
    readonly rules: readonly [];
  };
  readonly "getAdminAudit": {
    readonly access: "admin:security";
    readonly permission: "admin:security.getAdminAudit";
    readonly rules: readonly [];
  };
  readonly "getAdminCases": {
    readonly access: "admin:support";
    readonly permission: "admin:support.getAdminCases";
    readonly rules: readonly [];
  };
  readonly "getAdminCasesId": {
    readonly access: "admin:support";
    readonly permission: "admin:support.getAdminCasesId";
    readonly rules: readonly [];
  };
  readonly "getAdminCollectionChanges": {
    readonly access: "admin:finance";
    readonly permission: "admin:finance.getAdminCollectionChanges";
    readonly rules: readonly [];
  };
  readonly "getAdminCommissions": {
    readonly access: "admin:finance";
    readonly permission: "admin:finance.getAdminCommissions";
    readonly rules: readonly [];
  };
  readonly "getAdminContent": {
    readonly access: "admin:operations";
    readonly permission: "admin:operations.getAdminContent";
    readonly rules: readonly [];
  };
  readonly "getAdminDashboard": {
    readonly access: "admin:operations";
    readonly permission: "admin:operations.getAdminDashboard";
    readonly rules: readonly [];
  };
  readonly "getAdminDeliveries": {
    readonly access: "admin:operations";
    readonly permission: "admin:operations.getAdminDeliveries";
    readonly rules: readonly [];
  };
  readonly "getAdminDifferences": {
    readonly access: "admin:finance";
    readonly permission: "admin:finance.getAdminDifferences";
    readonly rules: readonly [];
  };
  readonly "getAdminDisputes": {
    readonly access: "admin:finance";
    readonly permission: "admin:finance.getAdminDisputes";
    readonly rules: readonly [];
  };
  readonly "getAdminExceptionReturns": {
    readonly access: "admin:finance";
    readonly permission: "admin:finance.getAdminExceptionReturns";
    readonly rules: readonly [];
  };
  readonly "getAdminExportsId": {
    readonly access: "admin:finance";
    readonly permission: "admin:finance.getAdminExportsId";
    readonly rules: readonly [];
  };
  readonly "getAdminFundAttempts": {
    readonly access: "admin:finance";
    readonly permission: "admin:finance.getAdminFundAttempts";
    readonly rules: readonly [];
  };
  readonly "getAdminHolds": {
    readonly access: "admin:support";
    readonly permission: "admin:support.getAdminHolds";
    readonly rules: readonly [];
  };
  readonly "getAdminInquiries": {
    readonly access: "admin:support";
    readonly permission: "admin:support.getAdminInquiries";
    readonly rules: readonly [];
  };
  readonly "getAdminInquiriesId": {
    readonly access: "admin:support";
    readonly permission: "admin:support.getAdminInquiriesId";
    readonly rules: readonly [];
  };
  readonly "getAdminInquiriesIdMessages": {
    readonly access: "admin:support";
    readonly permission: "admin:support.getAdminInquiriesIdMessages";
    readonly rules: readonly [];
  };
  readonly "getAdminInquiriesIdQuotes": {
    readonly access: "admin:support";
    readonly permission: "admin:support.getAdminInquiriesIdQuotes";
    readonly rules: readonly [];
  };
  readonly "getAdminJournals": {
    readonly access: "admin:finance";
    readonly permission: "admin:finance.getAdminJournals";
    readonly rules: readonly [];
  };
  readonly "getAdminMarkets": {
    readonly access: "admin:operations";
    readonly permission: "admin:operations.getAdminMarkets";
    readonly rules: readonly [];
  };
  readonly "getAdminMerchants": {
    readonly access: "admin:review";
    readonly permission: "admin:review.getAdminMerchants";
    readonly rules: readonly [];
  };
  readonly "getAdminMerchantsId": {
    readonly access: "admin:review";
    readonly permission: "admin:review.getAdminMerchantsId";
    readonly rules: readonly [];
  };
  readonly "getAdminOrders": {
    readonly access: "admin:support";
    readonly alternativePermission: "admin:finance.settlementCandidates";
    readonly permission: "admin:support.getAdminOrders";
    readonly rules: readonly [];
  };
  readonly "getAdminOrdersId": {
    readonly access: "admin:support";
    readonly permission: "admin:support.getAdminOrdersId";
    readonly rules: readonly [];
  };
  readonly "getAdminOrdersIdDocument": {
    readonly access: "admin:support";
    readonly permission: "admin:support.getAdminOrdersIdDocument";
    readonly rules: readonly [];
  };
  readonly "getAdminOrdersIdEvents": {
    readonly access: "admin:support";
    readonly permission: "admin:support.getAdminOrdersIdEvents";
    readonly rules: readonly [];
  };
  readonly "getAdminOrdersIdRefunds": {
    readonly access: "admin:support";
    readonly permission: "admin:support.getAdminOrdersIdRefunds";
    readonly rules: readonly [];
  };
  readonly "getAdminOrdersIdShipment": {
    readonly access: "admin:support";
    readonly permission: "admin:support.getAdminOrdersIdShipment";
    readonly rules: readonly [];
  };
  readonly "getAdminPayouts": {
    readonly access: "admin:finance";
    readonly permission: "admin:finance.getAdminPayouts";
    readonly rules: readonly [];
  };
  readonly "getAdminPayoutsId": {
    readonly access: "admin:finance";
    readonly permission: "admin:finance.getAdminPayoutsId";
    readonly rules: readonly [];
  };
  readonly "getAdminProducts": {
    readonly access: "admin:review";
    readonly permission: "admin:review.getAdminProducts";
    readonly rules: readonly [];
  };
  readonly "getAdminProductsIdRevisions": {
    readonly access: "admin:review";
    readonly permission: "admin:review.getAdminProductsIdRevisions";
    readonly rules: readonly [];
  };
  readonly "getAdminQuotesId": {
    readonly access: "admin:support";
    readonly permission: "admin:support.getAdminQuotesId";
    readonly rules: readonly [];
  };
  readonly "getAdminQuotesIdDocument": {
    readonly access: "admin:support";
    readonly permission: "admin:support.getAdminQuotesIdDocument";
    readonly rules: readonly [];
  };
  readonly "getAdminReceipts": {
    readonly access: "admin:finance";
    readonly permission: "admin:finance.getAdminReceipts";
    readonly rules: readonly [];
  };
  readonly "getAdminReceiptsId": {
    readonly access: "admin:finance";
    readonly permission: "admin:finance.getAdminReceiptsId";
    readonly rules: readonly [];
  };
  readonly "getAdminRefunds": {
    readonly access: "admin:finance";
    readonly permission: "admin:finance.getAdminRefunds";
    readonly rules: readonly [];
  };
  readonly "getAdminRoles": {
    readonly access: "admin:security";
    readonly permission: "admin:security.getAdminRoles";
    readonly rules: readonly [];
  };
  readonly "getAdminRoutes": {
    readonly access: "admin:operations";
    readonly permission: "admin:operations.getAdminRoutes";
    readonly rules: readonly [];
  };
  readonly "getAdminSettings": {
    readonly access: "admin:operations";
    readonly permission: "admin:operations.getAdminSettings";
    readonly rules: readonly [];
  };
  readonly "getAdminStatementsId": {
    readonly access: "admin:finance";
    readonly permission: "admin:finance.getAdminStatementsId";
    readonly rules: readonly [];
  };
  readonly "getAdminUsers": {
    readonly access: "admin:review";
    readonly permission: "admin:review.getAdminUsers";
    readonly rules: readonly [];
  };
  readonly "getAdminUsersId": {
    readonly access: "admin:review";
    readonly permission: "admin:review.getAdminUsersId";
    readonly rules: readonly [];
  };
  readonly "getCart": {
    readonly access: "buyer";
    readonly permission: "buyer.getCart";
    readonly rules: readonly [];
  };
  readonly "getCases": {
    readonly access: "buyer";
    readonly permission: "buyer.getCases";
    readonly rules: readonly [];
  };
  readonly "getCasesId": {
    readonly access: "buyer";
    readonly permission: "buyer.getCasesId";
    readonly rules: readonly [];
  };
  readonly "getCategories": {
    readonly access: "public";
    readonly rules: readonly [];
  };
  readonly "getContentSlug": {
    readonly access: "public";
    readonly rules: readonly [];
  };
  readonly "getFilesId": {
    readonly access: "shared";
    readonly permission: "shared.getFilesId";
    readonly rules: readonly [];
  };
  readonly "getFilesIdDownload": {
    readonly access: "shared";
    readonly permission: "shared.getFilesIdDownload";
    readonly rules: readonly [];
  };
  readonly "getHome": {
    readonly access: "public";
    readonly rules: readonly [];
  };
  readonly "getInquiries": {
    readonly access: "buyer";
    readonly permission: "buyer.getInquiries";
    readonly rules: readonly [];
  };
  readonly "getInquiriesId": {
    readonly access: "buyer";
    readonly permission: "buyer.getInquiriesId";
    readonly rules: readonly [];
  };
  readonly "getInquiriesIdMessages": {
    readonly access: "buyer";
    readonly permission: "buyer.getInquiriesIdMessages";
    readonly rules: readonly [];
  };
  readonly "getInquiriesIdQuotes": {
    readonly access: "buyer";
    readonly permission: "buyer.getInquiriesIdQuotes";
    readonly rules: readonly [];
  };
  readonly "getMarkets": {
    readonly access: "public";
    readonly rules: readonly [];
  };
  readonly "getMe": {
    readonly access: "buyer";
    readonly permission: "buyer.getMe";
    readonly rules: readonly [];
  };
  readonly "getNotifications": {
    readonly access: "shared";
    readonly permission: "shared.getNotifications";
    readonly rules: readonly [];
  };
  readonly "getOrders": {
    readonly access: "buyer";
    readonly permission: "buyer.getOrders";
    readonly rules: readonly [];
  };
  readonly "getOrdersId": {
    readonly access: "buyer";
    readonly permission: "buyer.getOrdersId";
    readonly rules: readonly [];
  };
  readonly "getOrdersIdDocument": {
    readonly access: "buyer";
    readonly permission: "buyer.getOrdersIdDocument";
    readonly rules: readonly [];
  };
  readonly "getOrdersIdEvents": {
    readonly access: "buyer";
    readonly permission: "buyer.getOrdersIdEvents";
    readonly rules: readonly [];
  };
  readonly "getOrdersIdRefunds": {
    readonly access: "buyer";
    readonly permission: "buyer.getOrdersIdRefunds";
    readonly rules: readonly [];
  };
  readonly "getOrdersIdShipment": {
    readonly access: "buyer";
    readonly permission: "buyer.getOrdersIdShipment";
    readonly rules: readonly [];
  };
  readonly "getProducts": {
    readonly access: "public";
    readonly rules: readonly [];
  };
  readonly "getProductsId": {
    readonly access: "public";
    readonly rules: readonly [];
  };
  readonly "getQuotesId": {
    readonly access: "buyer";
    readonly permission: "buyer.getQuotesId";
    readonly rules: readonly [];
  };
  readonly "getQuotesIdDocument": {
    readonly access: "buyer";
    readonly permission: "buyer.getQuotesIdDocument";
    readonly rules: readonly [];
  };
  readonly "getSession": {
    readonly access: "shared";
    readonly permission: "shared.getSession";
    readonly rules: readonly [];
  };
  readonly "getStores": {
    readonly access: "public";
    readonly rules: readonly [];
  };
  readonly "getStoresId": {
    readonly access: "public";
    readonly rules: readonly [];
  };
  readonly "getSupplierApplications": {
    readonly access: "supplier";
    readonly permission: "supplier.getSupplierApplications";
    readonly rules: readonly [];
  };
  readonly "getSupplierApplicationsId": {
    readonly access: "supplier";
    readonly permission: "supplier.getSupplierApplicationsId";
    readonly rules: readonly [];
  };
  readonly "getSupplierCases": {
    readonly access: "supplier";
    readonly permission: "supplier.getSupplierCases";
    readonly rules: readonly [];
  };
  readonly "getSupplierCasesId": {
    readonly access: "supplier";
    readonly permission: "supplier.getSupplierCasesId";
    readonly rules: readonly [];
  };
  readonly "getSupplierCollection": {
    readonly access: "supplier";
    readonly permission: "supplier.getSupplierCollection";
    readonly rules: readonly [];
  };
  readonly "getSupplierDashboard": {
    readonly access: "supplier";
    readonly permission: "supplier.getSupplierDashboard";
    readonly rules: readonly [];
  };
  readonly "getSupplierFinancePayouts": {
    readonly access: "supplier";
    readonly permission: "supplier.getSupplierFinancePayouts";
    readonly rules: readonly [];
  };
  readonly "getSupplierFinancePayoutsId": {
    readonly access: "supplier";
    readonly permission: "supplier.getSupplierFinancePayoutsId";
    readonly rules: readonly [];
  };
  readonly "getSupplierFinanceTransactions": {
    readonly access: "supplier";
    readonly permission: "supplier.getSupplierFinanceTransactions";
    readonly rules: readonly [];
  };
  readonly "getSupplierFreight": {
    readonly access: "supplier";
    readonly permission: "supplier.getSupplierFreight";
    readonly rules: readonly [];
  };
  readonly "getSupplierInquiries": {
    readonly access: "supplier";
    readonly permission: "supplier.getSupplierInquiries";
    readonly rules: readonly [];
  };
  readonly "getSupplierInquiriesId": {
    readonly access: "supplier";
    readonly permission: "supplier.getSupplierInquiriesId";
    readonly rules: readonly [];
  };
  readonly "getSupplierInquiriesIdMessages": {
    readonly access: "supplier";
    readonly permission: "supplier.getSupplierInquiriesIdMessages";
    readonly rules: readonly [];
  };
  readonly "getSupplierInquiriesIdQuotes": {
    readonly access: "supplier";
    readonly permission: "supplier.getSupplierInquiriesIdQuotes";
    readonly rules: readonly [];
  };
  readonly "getSupplierInventory": {
    readonly access: "supplier";
    readonly permission: "supplier.getSupplierInventory";
    readonly rules: readonly [];
  };
  readonly "getSupplierMerchant": {
    readonly access: "supplier";
    readonly permission: "supplier.getSupplierMerchant";
    readonly rules: readonly [];
  };
  readonly "getSupplierOrders": {
    readonly access: "supplier";
    readonly permission: "supplier.getSupplierOrders";
    readonly rules: readonly [];
  };
  readonly "getSupplierOrdersId": {
    readonly access: "supplier";
    readonly permission: "supplier.getSupplierOrdersId";
    readonly rules: readonly [];
  };
  readonly "getSupplierOrdersIdDocument": {
    readonly access: "supplier";
    readonly permission: "supplier.getSupplierOrdersIdDocument";
    readonly rules: readonly [];
  };
  readonly "getSupplierOrdersIdEvents": {
    readonly access: "supplier";
    readonly permission: "supplier.getSupplierOrdersIdEvents";
    readonly rules: readonly [];
  };
  readonly "getSupplierOrdersIdRefunds": {
    readonly access: "supplier";
    readonly permission: "supplier.getSupplierOrdersIdRefunds";
    readonly rules: readonly [];
  };
  readonly "getSupplierOrdersIdShipment": {
    readonly access: "supplier";
    readonly permission: "supplier.getSupplierOrdersIdShipment";
    readonly rules: readonly [];
  };
  readonly "getSupplierProducts": {
    readonly access: "supplier";
    readonly permission: "supplier.getSupplierProducts";
    readonly rules: readonly [];
  };
  readonly "getSupplierProductsIdRevisions": {
    readonly access: "supplier";
    readonly permission: "supplier.getSupplierProductsIdRevisions";
    readonly rules: readonly [];
  };
  readonly "getSupplierQuotesId": {
    readonly access: "supplier";
    readonly permission: "supplier.getSupplierQuotesId";
    readonly rules: readonly [];
  };
  readonly "getSupplierQuotesIdDocument": {
    readonly access: "supplier";
    readonly permission: "supplier.getSupplierQuotesIdDocument";
    readonly rules: readonly [];
  };
  readonly "getSupplierRoutes": {
    readonly access: "supplier";
    readonly permission: "supplier.getSupplierRoutes";
    readonly rules: readonly [];
  };
  readonly "getSupplierStore": {
    readonly access: "supplier";
    readonly permission: "supplier.getSupplierStore";
    readonly rules: readonly [];
  };
  readonly "postAddresses": {
    readonly access: "buyer";
    readonly permission: "buyer.postAddresses";
    readonly rules: readonly [];
  };
  readonly "postAdminApplicationsIdReview": {
    readonly access: "admin:review";
    readonly permission: "admin:review.postAdminApplicationsIdReview";
    readonly rules: readonly ["S04", "S05", "S08", "S09"];
  };
  readonly "postAdminApprovals": {
    readonly access: "admin:finance";
    readonly permission: "admin:finance.postAdminApprovals";
    readonly rules: readonly [];
  };
  readonly "postAdminAuthLogin": {
    readonly access: "public";
    readonly rules: readonly [];
  };
  readonly "postAdminCasesIdDecision": {
    readonly access: "admin:support";
    readonly permission: "admin:support.postAdminCasesIdDecision";
    readonly rules: readonly ["D06", "D07", "C03", "F01"];
  };
  readonly "postAdminCasesIdIntervene": {
    readonly access: "admin:support";
    readonly permission: "admin:support.postAdminCasesIdIntervene";
    readonly rules: readonly ["D04"];
  };
  readonly "postAdminCategories": {
    readonly access: "admin:operations";
    readonly permission: "admin:operations.postAdminCategories";
    readonly rules: readonly [];
  };
  readonly "postAdminCollectionChangesIdReview": {
    readonly access: "admin:finance";
    readonly permission: "admin:finance.postAdminCollectionChangesIdReview";
    readonly rules: readonly [];
  };
  readonly "postAdminCommissions": {
    readonly access: "admin:finance";
    readonly permission: "admin:finance.postAdminCommissions";
    readonly rules: readonly [];
  };
  readonly "postAdminContent": {
    readonly access: "admin:operations";
    readonly permission: "admin:operations.postAdminContent";
    readonly rules: readonly [];
  };
  readonly "postAdminContentPreviews": {
    readonly access: "admin:operations";
    readonly permission: "admin:operations.postAdminContentPreviews";
    readonly rules: readonly [];
  };
  readonly "postAdminDeliveriesIdReplay": {
    readonly access: "admin:operations";
    readonly permission: "admin:operations.postAdminDeliveriesIdReplay";
    readonly rules: readonly ["T07"];
  };
  readonly "postAdminDifferencesIdResolve": {
    readonly access: "admin:finance";
    readonly permission: "admin:finance.postAdminDifferencesIdResolve";
    readonly rules: readonly ["Z02"];
  };
  readonly "postAdminDisputes": {
    readonly access: "admin:finance";
    readonly permission: "admin:finance.postAdminDisputes";
    readonly rules: readonly [];
  };
  readonly "postAdminDisputesIdResolve": {
    readonly access: "admin:finance";
    readonly permission: "admin:finance.postAdminDisputesIdResolve";
    readonly rules: readonly [];
  };
  readonly "postAdminExceptionReturnsIdRetry": {
    readonly access: "admin:finance";
    readonly permission: "admin:finance.postAdminExceptionReturnsIdRetry";
    readonly rules: readonly ["X05"];
  };
  readonly "postAdminExports": {
    readonly access: "admin:finance";
    readonly permission: "admin:finance.postAdminExports";
    readonly rules: readonly [];
  };
  readonly "postAdminHolds": {
    readonly access: "admin:support";
    readonly permission: "admin:support.postAdminHolds";
    readonly rules: readonly ["G08", "L02", "L07"];
  };
  readonly "postAdminHoldsIdRelease": {
    readonly access: "admin:support";
    readonly permission: "admin:support.postAdminHoldsIdRelease";
    readonly rules: readonly ["L03"];
  };
  readonly "postAdminJournalsIdReversals": {
    readonly access: "admin:finance";
    readonly permission: "admin:finance.postAdminJournalsIdReversals";
    readonly rules: readonly [];
  };
  readonly "postAdminMarkets": {
    readonly access: "admin:operations";
    readonly permission: "admin:operations.postAdminMarkets";
    readonly rules: readonly [];
  };
  readonly "postAdminMerchantsIdResume": {
    readonly access: "admin:review";
    readonly permission: "admin:review.postAdminMerchantsIdResume";
    readonly rules: readonly ["S11"];
  };
  readonly "postAdminMerchantsIdSuspend": {
    readonly access: "admin:review";
    readonly permission: "admin:review.postAdminMerchantsIdSuspend";
    readonly rules: readonly ["S10"];
  };
  readonly "postAdminOrdersIdNotes": {
    readonly access: "admin:support";
    readonly permission: "admin:support.postAdminOrdersIdNotes";
    readonly rules: readonly [];
  };
  readonly "postAdminOrdersIdSettlementReview": {
    readonly access: "admin:finance";
    readonly permission: "admin:finance.postAdminOrdersIdSettlementReview";
    readonly rules: readonly ["L08", "L09"];
  };
  readonly "postAdminPayouts": {
    readonly access: "admin:finance";
    readonly permission: "admin:finance.postAdminPayouts";
    readonly rules: readonly ["Y01"];
  };
  readonly "postAdminPayoutsIdApprove": {
    readonly access: "admin:finance";
    readonly permission: "admin:finance.postAdminPayoutsIdApprove";
    readonly rules: readonly ["Y02", "L05"];
  };
  readonly "postAdminPayoutsIdCancel": {
    readonly access: "admin:finance";
    readonly permission: "admin:finance.postAdminPayoutsIdCancel";
    readonly rules: readonly [];
  };
  readonly "postAdminPayoutsIdRetry": {
    readonly access: "admin:finance";
    readonly permission: "admin:finance.postAdminPayoutsIdRetry";
    readonly rules: readonly ["Y06"];
  };
  readonly "postAdminProductsIdReview": {
    readonly access: "admin:review";
    readonly permission: "admin:review.postAdminProductsIdReview";
    readonly rules: readonly ["G03", "G04", "G07"];
  };
  readonly "postAdminProductsIdUnpublish": {
    readonly access: "admin:review";
    readonly permission: "admin:review.postAdminProductsIdUnpublish";
    readonly rules: readonly ["G08"];
  };
  readonly "postAdminReceiptsIdReturns": {
    readonly access: "admin:finance";
    readonly permission: "admin:finance.postAdminReceiptsIdReturns";
    readonly rules: readonly ["X01"];
  };
  readonly "postAdminRefundsIdRetry": {
    readonly access: "admin:finance";
    readonly permission: "admin:finance.postAdminRefundsIdRetry";
    readonly rules: readonly ["D09", "F01"];
  };
  readonly "postAdminRoleGrants": {
    readonly access: "admin:security";
    readonly permission: "admin:security.postAdminRoleGrants";
    readonly rules: readonly [];
  };
  readonly "postAdminRoleRevocations": {
    readonly access: "admin:security";
    readonly permission: "admin:security.postAdminRoleRevocations";
    readonly rules: readonly [];
  };
  readonly "postAdminRoles": {
    readonly access: "admin:security";
    readonly permission: "admin:security.postAdminRoles";
    readonly rules: readonly [];
  };
  readonly "postAdminRoutes": {
    readonly access: "admin:operations";
    readonly permission: "admin:operations.postAdminRoutes";
    readonly rules: readonly [];
  };
  readonly "postAdminSettings": {
    readonly access: "admin:operations";
    readonly permission: "admin:operations.postAdminSettings";
    readonly rules: readonly [];
  };
  readonly "postAdminStatementsImport": {
    readonly access: "admin:finance";
    readonly permission: "admin:finance.postAdminStatementsImport";
    readonly rules: readonly [];
  };
  readonly "postAdminTransfers": {
    readonly access: "admin:finance";
    readonly permission: "admin:finance.postAdminTransfers";
    readonly rules: readonly ["R01"];
  };
  readonly "postAdminTransfersIdVerify": {
    readonly access: "admin:finance";
    readonly permission: "admin:finance.postAdminTransfersIdVerify";
    readonly rules: readonly ["R02", "R03", "O03", "P05", "I02"];
  };
  readonly "postAdminUsersIdClose": {
    readonly access: "admin:review";
    readonly permission: "admin:review.postAdminUsersIdClose";
    readonly rules: readonly ["U04"];
  };
  readonly "postAdminUsersIdLock": {
    readonly access: "admin:review";
    readonly permission: "admin:review.postAdminUsersIdLock";
    readonly rules: readonly ["U02"];
  };
  readonly "postAdminUsersIdUnlock": {
    readonly access: "admin:review";
    readonly permission: "admin:review.postAdminUsersIdUnlock";
    readonly rules: readonly ["U03"];
  };
  readonly "postAuthEmailVerifications": {
    readonly access: "public";
    readonly rules: readonly [];
  };
  readonly "postAuthLogin": {
    readonly access: "public";
    readonly rules: readonly [];
  };
  readonly "postAuthLogout": {
    readonly access: "shared";
    readonly permission: "shared.postAuthLogout";
    readonly rules: readonly [];
  };
  readonly "postAuthPasswordResets": {
    readonly access: "public";
    readonly rules: readonly [];
  };
  readonly "postAuthRegister": {
    readonly access: "public";
    readonly rules: readonly ["U01"];
  };
  readonly "postAuthResetPassword": {
    readonly access: "public";
    readonly rules: readonly [];
  };
  readonly "postAuthVerifyEmail": {
    readonly access: "public";
    readonly rules: readonly [];
  };
  readonly "postCallbacksChannel": {
    readonly access: "callback";
    readonly rules: readonly ["B01"];
  };
  readonly "postCartLines": {
    readonly access: "buyer";
    readonly permission: "buyer.postCartLines";
    readonly rules: readonly [];
  };
  readonly "postCasesIdAppeal": {
    readonly access: "buyer";
    readonly permission: "buyer.postCasesIdAppeal";
    readonly rules: readonly ["C02", "D04", "L02"];
  };
  readonly "postCheckoutPreviews": {
    readonly access: "buyer";
    readonly permission: "buyer.postCheckoutPreviews";
    readonly rules: readonly [];
  };
  readonly "postFiles": {
    readonly access: "shared";
    readonly permission: "shared.postFiles";
    readonly rules: readonly ["U05"];
  };
  readonly "postInquiries": {
    readonly access: "buyer";
    readonly permission: "buyer.postInquiries";
    readonly rules: readonly ["Q01"];
  };
  readonly "postInquiriesIdMessages": {
    readonly access: "buyer";
    readonly permission: "buyer.postInquiriesIdMessages";
    readonly rules: readonly [];
  };
  readonly "postInquiriesIdReject": {
    readonly access: "buyer";
    readonly permission: "buyer.postInquiriesIdReject";
    readonly rules: readonly ["Q08"];
  };
  readonly "postInquiriesIdRenegotiate": {
    readonly access: "buyer";
    readonly permission: "buyer.postInquiriesIdRenegotiate";
    readonly rules: readonly ["Q04"];
  };
  readonly "postInquiriesIdReopen": {
    readonly access: "buyer";
    readonly permission: "buyer.postInquiriesIdReopen";
    readonly rules: readonly ["Q07"];
  };
  readonly "postInquiriesIdWithdraw": {
    readonly access: "buyer";
    readonly permission: "buyer.postInquiriesIdWithdraw";
    readonly rules: readonly ["Q09"];
  };
  readonly "postNotificationsIdRead": {
    readonly access: "shared";
    readonly permission: "shared.postNotificationsIdRead";
    readonly rules: readonly [];
  };
  readonly "postOrders": {
    readonly access: "buyer";
    readonly permission: "buyer.postOrders";
    readonly rules: readonly ["O01", "P01", "H01", "C01", "L01", "I01"];
  };
  readonly "postOrdersIdCancel": {
    readonly access: "buyer";
    readonly permission: "buyer.postOrdersIdCancel";
    readonly rules: readonly ["O02"];
  };
  readonly "postOrdersIdCases": {
    readonly access: "buyer";
    readonly permission: "buyer.postOrdersIdCases";
    readonly rules: readonly ["C02", "D01", "L02"];
  };
  readonly "postOrdersIdConfirmReceipt": {
    readonly access: "buyer";
    readonly permission: "buyer.postOrdersIdConfirmReceipt";
    readonly rules: readonly ["O05", "H03"];
  };
  readonly "postOrdersIdPayments": {
    readonly access: "buyer";
    readonly permission: "buyer.postOrdersIdPayments";
    readonly rules: readonly ["A01", "P02"];
  };
  readonly "postOrdersIdTransferProof": {
    readonly access: "buyer";
    readonly permission: "buyer.postOrdersIdTransferProof";
    readonly rules: readonly ["P02"];
  };
  readonly "postQuotesIdAccept": {
    readonly access: "buyer";
    readonly permission: "buyer.postQuotesIdAccept";
    readonly rules: readonly ["Q05", "O01", "P01", "H01", "C01", "L01", "I01"];
  };
  readonly "postSupplierApplications": {
    readonly access: "supplier";
    readonly permission: "supplier.postSupplierApplications";
    readonly rules: readonly ["S02", "S06"];
  };
  readonly "postSupplierApplicationsIdSubmit": {
    readonly access: "supplier";
    readonly permission: "supplier.postSupplierApplicationsIdSubmit";
    readonly rules: readonly ["S03", "S07"];
  };
  readonly "postSupplierAuthLogin": {
    readonly access: "public";
    readonly rules: readonly [];
  };
  readonly "postSupplierAuthRegister": {
    readonly access: "public";
    readonly rules: readonly ["U01"];
  };
  readonly "postSupplierCasesIdDecision": {
    readonly access: "supplier";
    readonly permission: "supplier.postSupplierCasesIdDecision";
    readonly rules: readonly ["D03", "D07", "C03", "F01"];
  };
  readonly "postSupplierCasesIdReview": {
    readonly access: "supplier";
    readonly permission: "supplier.postSupplierCasesIdReview";
    readonly rules: readonly ["D02"];
  };
  readonly "postSupplierCollectionChanges": {
    readonly access: "supplier";
    readonly permission: "supplier.postSupplierCollectionChanges";
    readonly rules: readonly [];
  };
  readonly "postSupplierFreight": {
    readonly access: "supplier";
    readonly permission: "supplier.postSupplierFreight";
    readonly rules: readonly [];
  };
  readonly "postSupplierInquiriesIdMessages": {
    readonly access: "supplier";
    readonly permission: "supplier.postSupplierInquiriesIdMessages";
    readonly rules: readonly [];
  };
  readonly "postSupplierInquiriesIdQuotes": {
    readonly access: "supplier";
    readonly permission: "supplier.postSupplierInquiriesIdQuotes";
    readonly rules: readonly ["Q02", "Q03"];
  };
  readonly "postSupplierInquiriesIdReject": {
    readonly access: "supplier";
    readonly permission: "supplier.postSupplierInquiriesIdReject";
    readonly rules: readonly ["Q08"];
  };
  readonly "postSupplierIntents": {
    readonly access: "supplier";
    readonly permission: "supplier.postSupplierIntents";
    readonly rules: readonly ["S01"];
  };
  readonly "postSupplierInventoryIdAdjustments": {
    readonly access: "supplier";
    readonly permission: "supplier.postSupplierInventoryIdAdjustments";
    readonly rules: readonly [];
  };
  readonly "postSupplierOrdersIdShip": {
    readonly access: "supplier";
    readonly permission: "supplier.postSupplierOrdersIdShip";
    readonly rules: readonly ["H02"];
  };
  readonly "postSupplierOrdersIdShipmentCorrections": {
    readonly access: "supplier";
    readonly permission: "supplier.postSupplierOrdersIdShipmentCorrections";
    readonly rules: readonly [];
  };
  readonly "postSupplierProducts": {
    readonly access: "supplier";
    readonly permission: "supplier.postSupplierProducts";
    readonly rules: readonly ["G01", "G05"];
  };
  readonly "postSupplierProductsIdPublish": {
    readonly access: "supplier";
    readonly permission: "supplier.postSupplierProductsIdPublish";
    readonly rules: readonly ["G06"];
  };
  readonly "postSupplierProductsIdRevisions": {
    readonly access: "supplier";
    readonly permission: "supplier.postSupplierProductsIdRevisions";
    readonly rules: readonly ["G01"];
  };
  readonly "postSupplierProductsIdUnpublish": {
    readonly access: "supplier";
    readonly permission: "supplier.postSupplierProductsIdUnpublish";
    readonly rules: readonly ["G08"];
  };
  readonly "postSupplierReturnChecks": {
    readonly access: "supplier";
    readonly permission: "supplier.postSupplierReturnChecks";
    readonly rules: readonly [];
  };
  readonly "postSupplierRevisionsIdSubmit": {
    readonly access: "supplier";
    readonly permission: "supplier.postSupplierRevisionsIdSubmit";
    readonly rules: readonly ["G02"];
  };
  readonly "postSupplierSessionStore": {
    readonly access: "supplier";
    readonly permission: "supplier.postSupplierSessionStore";
    readonly rules: readonly [];
  };
  readonly "putAddressesId": {
    readonly access: "buyer";
    readonly permission: "buyer.putAddressesId";
    readonly rules: readonly [];
  };
  readonly "putAdminCategoriesId": {
    readonly access: "admin:operations";
    readonly permission: "admin:operations.putAdminCategoriesId";
    readonly rules: readonly [];
  };
  readonly "putCartLinesId": {
    readonly access: "buyer";
    readonly permission: "buyer.putCartLinesId";
    readonly rules: readonly [];
  };
  readonly "putMeCompany": {
    readonly access: "buyer";
    readonly permission: "buyer.putMeCompany";
    readonly rules: readonly [];
  };
  readonly "putSupplierApplicationsId": {
    readonly access: "supplier";
    readonly permission: "supplier.putSupplierApplicationsId";
    readonly rules: readonly [];
  };
  readonly "putSupplierRevisionsId": {
    readonly access: "supplier";
    readonly permission: "supplier.putSupplierRevisionsId";
    readonly rules: readonly [];
  };
  readonly "putSupplierStore": {
    readonly access: "supplier";
    readonly permission: "supplier.putSupplierStore";
    readonly rules: readonly [];
  };
};
