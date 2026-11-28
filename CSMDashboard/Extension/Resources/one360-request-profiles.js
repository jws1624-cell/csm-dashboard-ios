(function(root,factory){if(typeof module==='object'&&module.exports){module.exports=factory();}else{root.One360RequestProfiles=factory();}})(typeof globalThis!=='undefined'?globalThis:this,function(){'use strict';var data={
  "generatedAt": "2026-11-28T19:19:11.780Z",
  "schemaVersion": 1,
  "sourceMetadataQueryVersion": "546",
  "taxonomy": {
    "all": [
      "SADA.2026",
      "SABTP.2026"
    ],
    "bdc": [
      "SADA.2026"
    ],
    "btp": [
      "SABTP.2026"
    ]
  },
  "profiles": {
    "account": {
      "request": {
        "appId": "a65523c8-ea3d-4cfb-ada1-7aa8c137998b",
        "host": "one360.for.sap",
        "datablockId": "bcc30915-5409-4951-97b6-a3101b87be9a",
        "version": "546",
        "payload": {
          "filters": [],
          "sortSteps": [],
          "parameterValues": [
            {
              "id": "6cf878b9-006a-4138-97b3-62060a6c25a7",
              "isDatablockParameterValues": false,
              "parameter": "IP_ACCOUNT_SELECTION",
              "properties": {
                "immutable": false
              },
              "values": [
                "0000163611"
              ],
              "isNucleusParameterValue": true,
              "nucleusParameterId": "nucleus_id_0"
            },
            {
              "id": "82d57bea-e0ae-45a5-a4c7-904b8652386e",
              "isDatablockParameterValues": false,
              "parameter": "IP_DASHBOARD_TYPE",
              "properties": {
                "immutable": false
              },
              "values": [
                "SINGLE_CUSTOMER"
              ],
              "isNucleusParameterValue": true,
              "nucleusParameterId": "nucleus_id_1"
            }
          ],
          "limit": 1,
          "columns": [
            "CUSTOMER",
            "CUSTOMER_ID",
            "CUSTOMER_ERP_ID",
            "GLOBAL_ULTIMATE",
            "GLOBAL_ULTIMATE_ID",
            "CRM_ACCOUNT_LABEL",
            "ACTIVE_STATUS_02",
            "IS_PB_CENTRAL_BLOCK",
            "IS_PB_NOT_RELEASED"
          ]
        },
        "provenance": {
          "harFile": "/Users/woosuk/Downloads/btp2.har",
          "originalUrl": "https://one360.for.sap/api/datablocks/v1/apps/a65523c8-ea3d-4cfb-ada1-7aa8c137998b/datablocks/bcc30915-5409-4951-97b6-a3101b87be9a/fetch-data?version=539",
          "startedDateTime": "2026-11-24T09:52:49.581Z",
          "alterations": [
            "account literal",
            "version546",
            "limit/metadata identity columns"
          ]
        }
      },
      "aliases": {
        "CRMAccountID": "CUSTOMER_ID",
        "CRMAccountName_title": "CUSTOMER",
        "SAPViewTopParent": "GLOBAL_ULTIMATE_ID"
      },
      "requiredFields": [
        "CUSTOMER_ID",
        "CUSTOMER",
        "GLOBAL_ULTIMATE_ID"
      ],
      "responseSaField": null,
      "requiredGuFields": [
        "GLOBAL_ULTIMATE_ID"
      ],
      "requiresAccount": true,
      "allowGu": false,
      "allowAllSa": false,
      "allowAllMetrics": false,
      "paginate": false,
      "pageSize": 1,
      "paginationVerified": true,
      "pagingProtocolEvidence": "Shared Nucleus offset/limit DTO verified by distinct contract pages25 and financial pages500+5; captured per-profile page size retained and repeated-page guard required",
      "dataVerified": true,
      "responseSchemaVerified": true,
      "unavailableRequiredFields": [],
      "unknownMetadataFields": [],
      "provenance": {
        "label": "customer-main",
        "requestEvidence": {
          "harFile": "/Users/woosuk/Downloads/btp2.har",
          "originalUrl": "https://one360.for.sap/api/datablocks/v1/apps/a65523c8-ea3d-4cfb-ada1-7aa8c137998b/datablocks/bcc30915-5409-4951-97b6-a3101b87be9a/fetch-data?version=539",
          "startedDateTime": "2026-11-24T09:52:49.581Z",
          "alterations": [
            "account literal",
            "version546",
            "limit/metadata identity columns"
          ]
        },
        "metadataOnly": false,
        "dataVerifiedAt": "2026-11-28T18:27:50.458Z"
      }
    },
    "contracts": {
      "request": {
        "appId": "a65523c8-ea3d-4cfb-ada1-7aa8c137998b",
        "host": "one360.for.sap",
        "datablockId": "86848a71-de3d-4dd7-a1a7-78db1244ae9b",
        "version": "546",
        "payload": {
          "filters": [
            {
              "connectionOperator": "AND",
              "operator": "AND",
              "properties": {
                "immutable": false,
                "showInFrontend": true
              },
              "values": [
                {
                  "column": "SOLUTION_AREA_ID",
                  "operator": "IN",
                  "values": [
                    "SADA.2026",
                    "SABTP.2026"
                  ],
                  "isFilledFromContext": true,
                  "filterBlockId": "runtimeFilterBlock",
                  "isDatablockFilter": false,
                  "connectionOperator": "AND",
                  "isNucleusFilter": true,
                  "nucleusFilterId": "nucleus_id_0"
                },
                {
                  "column": "ITEM_PAST_CURRENT_FUTURE",
                  "operator": "IN",
                  "values": [
                    "Current"
                  ],
                  "isFilledFromContext": true,
                  "filterBlockId": "runtimeFilterBlock",
                  "isDatablockFilter": false,
                  "connectionOperator": "AND",
                  "isNucleusFilter": true,
                  "nucleusFilterId": "nucleus_id_1"
                }
              ],
              "filterBlockId": "runtimeFilterBlock",
              "isFilledFromContext": false
            }
          ],
          "sortSteps": [],
          "parameterValues": [
            {
              "id": "00fdc6a1-ea83-4deb-80f1-32222e92f35f",
              "isDatablockParameterValues": false,
              "parameter": "IP_ACCOUNT_SELECTION",
              "properties": {
                "immutable": false
              },
              "values": [
                "0000163611"
              ],
              "isNucleusParameterValue": true,
              "nucleusParameterId": "nucleus_id_39"
            },
            {
              "id": "700e738c-f964-464b-8bd2-4699a49ae835",
              "isDatablockParameterValues": false,
              "parameter": "IP_DASHBOARD_TYPE",
              "properties": {
                "immutable": false
              },
              "values": [
                "SINGLE_CUSTOMER"
              ],
              "isNucleusParameterValue": true,
              "nucleusParameterId": "nucleus_id_40"
            },
            {
              "id": "489ff4ad-ebc3-4719-bc13-4c0d1e71c14d",
              "isDatablockParameterValues": false,
              "parameter": "IP_CURRENCY",
              "properties": {
                "immutable": false
              },
              "values": [
                "EUR"
              ],
              "isNucleusParameterValue": true,
              "nucleusParameterId": "nucleus_id_42"
            }
          ],
          "columns": [
            "INITIAL_ORDER",
            "ORDER",
            "STATUS",
            "CONTRACT_START_DATE_ITEM",
            "CONTRACT_END_DATE_ITEM",
            "MATERIAL_ID_UNPADDED",
            "IS_STATISTICAL",
            "QUANTITY",
            "NET_VALUE_DOC_CURRENCY_RESTRICTED",
            "ACTIVE_ACV_DOC_CURRENCY_RESTRICTED",
            "ACTIVE_ACV_RESTRICTED",
            "AVERAGE_ACV_RESTRICTED",
            "TCV_RESTRICTED",
            "CUSTOMER_ID",
            "CUSTOMER",
            "MATERIAL",
            "LOGICAL_PRODUCT",
            "SOLUTION_AREA_ID",
            "SOLUTION_AREA",
            "ITEM_PAST_CURRENT_FUTURE",
            "DEAL_STATUS",
            "DOCUMENT_CURRENCY",
            "CURRENT_ITEM",
            "ORDER_TYPE_ID",
            "SALES_DOCUMENT_TYPE",
            "RENEWAL_TYPE",
            "SUB_SOLUTION_AREA",
            "GLOBAL_ULTIMATE_ID"
          ],
          "limit": 25
        },
        "provenance": {
          "harFile": "/Users/woosuk/Downloads/btp2.har",
          "originalUrl": "https://one360.for.sap/api/datablocks/v1/apps/a65523c8-ea3d-4cfb-ada1-7aa8c137998b/datablocks/86848a71-de3d-4dd7-a1a7-78db1244ae9b/fetch-data?version=539",
          "startedDateTime": "2026-11-24T09:52:52.844Z",
          "columnSource": "18e9098e-77ff-4226-983e-67f43fece205.json#cloudcontractstable-1",
          "alterations": [
            "account literal",
            "version546",
            "columns=inline shown + metadata identity/phase",
            "limit25"
          ],
          "extraSource": "18e9098e-77ff-4226-983e-67f43fece205.json#pastcontractslist-copy",
          "extraAlteration": "Current contract metadata published-output projection"
        }
      },
      "aliases": {
        "Account_ID": "CUSTOMER_ID",
        "Global_Ultimate_Account_ID": "GLOBAL_ULTIMATE_ID",
        "InitialOrder": "INITIAL_ORDER",
        "Order": "ORDER",
        "SalesDocumentType": "ORDER_TYPE_ID",
        "Item_Past_Current_Future": "ITEM_PAST_CURRENT_FUTURE",
        "Status": "STATUS",
        "Contract_Start_Date_Item_": "CONTRACT_START_DATE_ITEM",
        "Contract_End_Date_Item_": "CONTRACT_END_DATE_ITEM",
        "MaterialID": "MATERIAL_ID_UNPADDED",
        "Quantity": "QUANTITY",
        "Active_ACV_Restricted": "ACTIVE_ACV_RESTRICTED",
        "TCV_Restricted": "TCV_RESTRICTED",
        "Sub_Solution_Area": "SUB_SOLUTION_AREA",
        "Solution_Area_ID": "SOLUTION_AREA_ID",
        "Renewal_Type": "RENEWAL_TYPE"
      },
      "requiredFields": [
        "CUSTOMER_ID",
        "GLOBAL_ULTIMATE_ID",
        "INITIAL_ORDER",
        "ORDER",
        "ORDER_TYPE_ID",
        "ITEM_PAST_CURRENT_FUTURE",
        "STATUS",
        "CONTRACT_START_DATE_ITEM",
        "CONTRACT_END_DATE_ITEM",
        "MATERIAL_ID_UNPADDED",
        "QUANTITY",
        "ACTIVE_ACV_RESTRICTED",
        "TCV_RESTRICTED",
        "SUB_SOLUTION_AREA",
        "SOLUTION_AREA_ID",
        "RENEWAL_TYPE"
      ],
      "responseSaField": "SOLUTION_AREA_ID",
      "requiredGuFields": [
        "GLOBAL_ULTIMATE_ID"
      ],
      "requiresAccount": true,
      "allowGu": true,
      "allowAllSa": true,
      "allowAllMetrics": false,
      "paginate": true,
      "pageSize": 25,
      "paginationVerified": true,
      "pagingProtocolEvidence": "Shared Nucleus offset/limit DTO verified by distinct contract pages25 and financial pages500+5; captured per-profile page size retained and repeated-page guard required",
      "dataVerified": true,
      "responseSchemaVerified": true,
      "unavailableRequiredFields": [],
      "unknownMetadataFields": [],
      "provenance": {
        "label": "contracts-current-published",
        "requestEvidence": {
          "harFile": "/Users/woosuk/Downloads/btp2.har",
          "originalUrl": "https://one360.for.sap/api/datablocks/v1/apps/a65523c8-ea3d-4cfb-ada1-7aa8c137998b/datablocks/86848a71-de3d-4dd7-a1a7-78db1244ae9b/fetch-data?version=539",
          "startedDateTime": "2026-11-24T09:52:52.844Z",
          "columnSource": "18e9098e-77ff-4226-983e-67f43fece205.json#cloudcontractstable-1",
          "alterations": [
            "account literal",
            "version546",
            "columns=inline shown + metadata identity/phase",
            "limit25"
          ],
          "extraSource": "18e9098e-77ff-4226-983e-67f43fece205.json#pastcontractslist-copy",
          "extraAlteration": "Current contract metadata published-output projection"
        },
        "metadataOnly": false,
        "dataVerifiedAt": "2026-11-28T18:37:18.751Z"
      }
    },
    "cacv": {
      "request": {
        "appId": "a65523c8-ea3d-4cfb-ada1-7aa8c137998b",
        "host": "one360.for.sap",
        "datablockId": "96a97eb7-8ede-490d-a318-8ff226fcd2cc",
        "version": "546",
        "payload": {
          "filters": [
            {
              "connectionOperator": "AND",
              "operator": "AND",
              "properties": {
                "immutable": false,
                "showInFrontend": true
              },
              "values": [
                {
                  "column": "month",
                  "operator": "GT_EQ",
                  "values": [
                    "${exp:currentMonth-14M}"
                  ],
                  "isFilledFromContext": true,
                  "filterBlockId": "runtimeFilterBlock",
                  "isDatablockFilter": false,
                  "connectionOperator": "AND",
                  "isNucleusFilter": true,
                  "nucleusFilterId": "nucleus_id_0"
                },
                {
                  "column": "SCOPE",
                  "operator": "IN",
                  "values": [
                    "Compensation Relevant"
                  ],
                  "isFilledFromContext": true,
                  "filterBlockId": "runtimeFilterBlock",
                  "isDatablockFilter": false,
                  "connectionOperator": "AND",
                  "isNucleusFilter": true,
                  "nucleusFilterId": "nucleus_id_1"
                },
                {
                  "cachedLabels": {},
                  "column": "SOLUTION_AREA_ID",
                  "id": "7f471ad2-e2bc-49d9-981c-935f76761167",
                  "isDatablockFilter": false,
                  "operator": "IN",
                  "properties": {
                    "immutable": true,
                    "showInFrontend": true
                  },
                  "values": [
                    "SADA.2026"
                  ],
                  "connectionOperator": "AND",
                  "isNucleusFilter": true,
                  "nucleusFilterId": "nucleus_id_35",
                  "filterBlockId": "runtimeFilterBlock",
                  "resolveOnly": false,
                  "isEntryKeyFilter": false,
                  "isFilledFromContext": true
                }
              ],
              "filterBlockId": "runtimeFilterBlock",
              "isFilledFromContext": false
            }
          ],
          "sortSteps": [
            {
              "alwaysApply": false,
              "column": "month",
              "direction": "ASC",
              "isDatablockSortStep": false,
              "properties": {}
            }
          ],
          "parameterValues": [
            {
              "id": "72e58c70-65d3-441b-850a-992ed358ffe5",
              "isDatablockParameterValues": false,
              "parameter": "IP_ACCOUNT_SELECTION",
              "properties": {
                "immutable": false
              },
              "values": [
                "0000163611"
              ],
              "isNucleusParameterValue": true,
              "nucleusParameterId": "nucleus_id_40"
            },
            {
              "id": "5a1e5f28-9869-4990-8511-14cb9687262f",
              "isDatablockParameterValues": false,
              "parameter": "IP_DASHBOARD_TYPE",
              "properties": {
                "immutable": false
              },
              "values": [
                "SINGLE_CUSTOMER"
              ],
              "isNucleusParameterValue": true,
              "nucleusParameterId": "nucleus_id_41"
            }
          ],
          "columns": [
            "month",
            "CUSTOMER_ID",
            "CUSTOMER",
            "LOGICAL_PRODUCT_ID",
            "MATERIAL_ID",
            "SOLUTION_AREA_ID",
            "SOLUTION_AREA",
            "SUB_SOLUTION_AREA",
            "MONTHLY_ACV_BUD_CY_EUR_FINANCIAL_RESTRICTED",
            "MONTHLY_CONSUMED_ACV_BUD_CY_EUR_FINANCIAL_RESTRICTED",
            "CONSUMPTION_RATIO",
            "RELEASE_FLAG",
            "SCOPE"
          ],
          "limit": 500
        },
        "provenance": {
          "harFile": "/Users/woosuk/Downloads/btp2.har",
          "originalUrl": "https://one360.for.sap/api/datablocks/v1/apps/a65523c8-ea3d-4cfb-ada1-7aa8c137998b/datablocks/96a97eb7-8ede-490d-a318-8ff226fcd2cc/fetch-data?version=539",
          "startedDateTime": "2026-11-24T09:52:57.688Z",
          "alterations": [
            "account literal",
            "version546"
          ],
          "extraAlteration": "Historical per-product monthly financial projection; no AI_FLAG filter",
          "extraSource": "Current cACV Details metadata + exact generalmonthly HAR filter/parameter wrapper",
          "saFilterEvidence": "cacv-2025-taxonomy-SADA-2026: exact captured SA filter validated nonzero; null scope removes it"
        }
      },
      "aliases": {
        "Account_ID": "CUSTOMER_ID",
        "Month": "month",
        "Logical_Product_ID": "LOGICAL_PRODUCT_ID",
        "Solution_Area_ID": "SOLUTION_AREA_ID",
        "Monthly_CACV_EUR_Budget_Current_Year_Financial_Restricted": "MONTHLY_CONSUMED_ACV_BUD_CY_EUR_FINANCIAL_RESTRICTED"
      },
      "requiredFields": [
        "CUSTOMER_ID",
        "month",
        "LOGICAL_PRODUCT_ID",
        "SOLUTION_AREA_ID",
        "MONTHLY_CONSUMED_ACV_BUD_CY_EUR_FINANCIAL_RESTRICTED"
      ],
      "responseSaField": "SOLUTION_AREA_ID",
      "requiredGuFields": [
        "GLOBAL_ULTIMATE_ID"
      ],
      "requiresAccount": true,
      "allowGu": false,
      "allowAllSa": true,
      "allowAllMetrics": false,
      "paginate": true,
      "pageSize": 500,
      "paginationVerified": true,
      "pagingProtocolEvidence": "Shared Nucleus offset/limit DTO verified by distinct contract pages25 and financial pages500+5; captured per-profile page size retained and repeated-page guard required",
      "dataVerified": true,
      "responseSchemaVerified": true,
      "unavailableRequiredFields": [],
      "unknownMetadataFields": [],
      "provenance": {
        "label": "cacv-historical-products-all-sa",
        "requestEvidence": {
          "harFile": "/Users/woosuk/Downloads/btp2.har",
          "originalUrl": "https://one360.for.sap/api/datablocks/v1/apps/a65523c8-ea3d-4cfb-ada1-7aa8c137998b/datablocks/96a97eb7-8ede-490d-a318-8ff226fcd2cc/fetch-data?version=539",
          "startedDateTime": "2026-11-24T09:52:57.688Z",
          "alterations": [
            "account literal",
            "version546"
          ],
          "extraAlteration": "Historical per-product monthly financial projection; no AI_FLAG filter",
          "extraSource": "Current cACV Details metadata + exact generalmonthly HAR filter/parameter wrapper",
          "saFilterEvidence": "cacv-2025-taxonomy-SADA-2026: exact captured SA filter validated nonzero; null scope removes it"
        },
        "metadataOnly": false,
        "dataVerifiedAt": "2026-11-28T18:37:33.511Z"
      }
    },
    "licenseSnapshot": {
      "request": {
        "appId": "a65523c8-ea3d-4cfb-ada1-7aa8c137998b",
        "host": "one360.for.sap",
        "datablockId": "37e52f92-f27d-432e-bca0-6c33e3871649",
        "version": "546",
        "payload": {
          "filters": [
            {
              "connectionOperator": "AND",
              "operator": "AND",
              "properties": {
                "immutable": false,
                "showInFrontend": true
              },
              "values": [
                {
                  "cachedLabels": {},
                  "column": "SOLUTION_AREA_KEY",
                  "id": "667905c6-995d-4184-8ea0-5e1446ac3bf6",
                  "isDatablockFilter": false,
                  "operator": "IN",
                  "properties": {
                    "immutable": true,
                    "showInFrontend": true
                  },
                  "values": [
                    "SADA.2026",
                    "SABTP.2026"
                  ],
                  "connectionOperator": "AND",
                  "isNucleusFilter": true,
                  "nucleusFilterId": "nucleus_id_43",
                  "filterBlockId": "runtimeFilterBlock",
                  "resolveOnly": false,
                  "isEntryKeyFilter": false,
                  "isFilledFromContext": true
                },
                {
                  "cachedLabels": {},
                  "column": "CURRENT_RECORD_VALID",
                  "id": "aa5d51fd-48aa-470a-8332-30e6b10c2441",
                  "isDatablockFilter": false,
                  "operator": "IN",
                  "properties": {
                    "immutable": false,
                    "showInFrontend": false
                  },
                  "values": [
                    "Yes"
                  ],
                  "connectionOperator": "AND",
                  "isNucleusFilter": true,
                  "nucleusFilterId": "nucleus_id_45",
                  "filterBlockId": "runtimeFilterBlock",
                  "resolveOnly": false,
                  "isEntryKeyFilter": false,
                  "isFilledFromContext": false
                }
              ],
              "filterBlockId": "runtimeFilterBlock",
              "isFilledFromContext": false
            }
          ],
          "sortSteps": [
            {
              "alwaysApply": false,
              "column": "METRIC_ID",
              "direction": "ASC",
              "isDatablockSortStep": false,
              "properties": {}
            }
          ],
          "parameterValues": [
            {
              "id": "83062371-3bef-4397-af7f-c4deaa4a1005",
              "isDatablockParameterValues": false,
              "parameter": "IP_ACCOUNT_SELECTION",
              "properties": {
                "immutable": false
              },
              "values": [
                "0000163611"
              ],
              "isNucleusParameterValue": true,
              "nucleusParameterId": "nucleus_id_48"
            },
            {
              "id": "ab6cef1d-1899-4b5b-aa3e-ab74ec44b82d",
              "isDatablockParameterValues": false,
              "parameter": "IP_DASHBOARD_TYPE",
              "properties": {
                "immutable": false
              },
              "values": [
                "SINGLE_CUSTOMER"
              ],
              "isNucleusParameterValue": true,
              "nucleusParameterId": "nucleus_id_49"
            }
          ],
          "limit": 20,
          "offset": 0,
          "columns": [
            "METRIC_ID",
            "UTILIZATION_PERCENTAGE",
            "NO_ENTITLED",
            "NO_UTILIZED",
            "NO_DELTA",
            "TENANT_COUNTER",
            "METRIC_TEXT",
            "CUSTOMER_INFO_SHEET_LINK",
            "METRIC_STATUS_CALC",
            "not-licensed-calculation",
            "CUSTOMER_ID",
            "UNLIMITED_ENTITLEMENT_FLAG",
            "RELATION_TYPE",
            "SOLUTION_AREA",
            "CALENDAR_MONTH",
            "SOLUTION_AREA_KEY",
            "SUB_SOLUTION_AREA_KEY"
          ]
        },
        "provenance": {
          "harFile": "/Users/woosuk/Downloads/btp2.har",
          "originalUrl": "https://one360.for.sap/api/datablocks/v1/apps/a65523c8-ea3d-4cfb-ada1-7aa8c137998b/datablocks/37e52f92-f27d-432e-bca0-6c33e3871649/fetch-data?version=539",
          "startedDateTime": "2026-11-24T09:52:58.152Z",
          "alterations": [
            "account literal",
            "version546",
            "limit/metadata identity columns"
          ],
          "extraAlteration": "SA keys projection fromcurrentmetadata"
        }
      },
      "aliases": {
        "Account_ID": "CUSTOMER_ID",
        "MetricID": "METRIC_ID",
        "MetricText": "METRIC_TEXT",
        "Solution_Area": "SOLUTION_AREA",
        "Solution_Area_ID": "SOLUTION_AREA_KEY",
        "_Licensed": "NO_ENTITLED",
        "_ActualMeasured": "NO_UTILIZED",
        "Metric_Status_Text": "METRIC_STATUS_CALC",
        "Unlimited_Entitlement_Flag": "UNLIMITED_ENTITLEMENT_FLAG"
      },
      "requiredFields": [
        "CUSTOMER_ID",
        "METRIC_ID",
        "METRIC_TEXT",
        "SOLUTION_AREA",
        "SOLUTION_AREA_KEY",
        "NO_ENTITLED",
        "NO_UTILIZED",
        "METRIC_STATUS_CALC",
        "UNLIMITED_ENTITLEMENT_FLAG"
      ],
      "responseSaField": "SOLUTION_AREA_KEY",
      "requiredGuFields": [
        "GLOBAL_ULTIMATE_ID"
      ],
      "requiresAccount": true,
      "allowGu": false,
      "allowAllSa": true,
      "allowAllMetrics": true,
      "paginate": true,
      "pageSize": 20,
      "paginationVerified": true,
      "pagingProtocolEvidence": "Shared Nucleus offset/limit DTO verified by distinct contract pages25 and financial pages500+5; captured per-profile page size retained and repeated-page guard required",
      "dataVerified": true,
      "responseSchemaVerified": true,
      "unavailableRequiredFields": [],
      "unknownMetadataFields": [],
      "provenance": {
        "label": "license-public-snapshot-sa-keys",
        "requestEvidence": {
          "harFile": "/Users/woosuk/Downloads/btp2.har",
          "originalUrl": "https://one360.for.sap/api/datablocks/v1/apps/a65523c8-ea3d-4cfb-ada1-7aa8c137998b/datablocks/37e52f92-f27d-432e-bca0-6c33e3871649/fetch-data?version=539",
          "startedDateTime": "2026-11-24T09:52:58.152Z",
          "alterations": [
            "account literal",
            "version546",
            "limit/metadata identity columns"
          ],
          "extraAlteration": "SA keys projection fromcurrentmetadata"
        },
        "metadataOnly": false,
        "dataVerifiedAt": "2026-11-28T18:47:37.529Z"
      }
    },
    "licenseTrend": {
      "request": {
        "appId": "a65523c8-ea3d-4cfb-ada1-7aa8c137998b",
        "host": "one360.for.sap",
        "datablockId": "37e52f92-f27d-432e-bca0-6c33e3871649",
        "version": "546",
        "payload": {
          "filters": [
            {
              "connectionOperator": "AND",
              "operator": "AND",
              "properties": {
                "immutable": false,
                "showInFrontend": true
              },
              "values": [
                {
                  "column": "CUSTOMER_ID",
                  "operator": "IN",
                  "values": [
                    "0000163611"
                  ],
                  "isFilledFromContext": true,
                  "filterBlockId": "runtimeFilterBlock",
                  "isDatablockFilter": false,
                  "connectionOperator": "AND",
                  "isNucleusFilter": true,
                  "nucleusFilterId": "nucleus_id_0"
                },
                {
                  "column": "SOLUTION_AREA_KEY",
                  "operator": "IN",
                  "values": [
                    "SADA.2026",
                    "SABTP.2026"
                  ],
                  "isFilledFromContext": true,
                  "filterBlockId": "runtimeFilterBlock",
                  "isDatablockFilter": false,
                  "connectionOperator": "AND",
                  "isNucleusFilter": true,
                  "nucleusFilterId": "nucleus_id_1"
                },
                {
                  "column": "METRIC_ID",
                  "operator": "IN",
                  "values": [
                    "CH110"
                  ],
                  "isFilledFromContext": true,
                  "filterBlockId": "runtimeFilterBlock",
                  "isDatablockFilter": false,
                  "connectionOperator": "AND",
                  "isNucleusFilter": true,
                  "nucleusFilterId": "nucleus_id_2"
                }
              ],
              "filterBlockId": "runtimeFilterBlock",
              "isFilledFromContext": false
            }
          ],
          "sortSteps": [
            {
              "alwaysApply": false,
              "column": "CALENDAR_MONTH",
              "direction": "ASC",
              "isDatablockSortStep": false,
              "properties": {}
            }
          ],
          "parameterValues": [
            {
              "id": "83062371-3bef-4397-af7f-c4deaa4a1005",
              "isDatablockParameterValues": false,
              "parameter": "IP_ACCOUNT_SELECTION",
              "properties": {
                "immutable": false
              },
              "values": [
                "0000163611"
              ],
              "isNucleusParameterValue": true,
              "nucleusParameterId": "nucleus_id_48"
            },
            {
              "id": "ab6cef1d-1899-4b5b-aa3e-ab74ec44b82d",
              "isDatablockParameterValues": false,
              "parameter": "IP_DASHBOARD_TYPE",
              "properties": {
                "immutable": false
              },
              "values": [
                "SINGLE_CUSTOMER"
              ],
              "isNucleusParameterValue": true,
              "nucleusParameterId": "nucleus_id_49"
            }
          ],
          "limit": 24,
          "offset": 0,
          "columns": [
            "NO_MEASURED_MAX",
            "NO_ENTITLED_MAX",
            "CALENDAR_MONTH",
            "CUSTOMER_ID",
            "METRIC_ID",
            "SOLUTION_AREA_KEY",
            "SUB_SOLUTION_AREA_KEY",
            "NO_UTILIZED",
            "NO_ENTITLED",
            "NO_MEASURED"
          ]
        },
        "provenance": {
          "harFile": "/Users/woosuk/Downloads/btp2.har",
          "originalUrl": "https://one360.for.sap/api/datablocks/v1/apps/a65523c8-ea3d-4cfb-ada1-7aa8c137998b/datablocks/37e52f92-f27d-432e-bca0-6c33e3871649/fetch-data?version=539",
          "startedDateTime": "2026-11-24T09:52:58.152Z",
          "alterations": [
            "account literal",
            "version546",
            "limit/metadata identity columns"
          ],
          "extraSource": "cache-screens/e688a3dd-8008-42a0-8ae0-0e3d5a6a8548.json#licenseconsumptiontrendchart-30",
          "extraAlteration": "Fields-only projection toexactcurrentchart30 utilized/measured/entitled columns"
        }
      },
      "aliases": {
        "Account_ID": "CUSTOMER_ID",
        "MetricID": "METRIC_ID",
        "No_Utilized_Max_": "NO_UTILIZED",
        "No_Entitled_Max_": "NO_ENTITLED",
        "CalendarMonthYYYYMM": "CALENDAR_MONTH"
      },
      "requiredFields": [
        "CUSTOMER_ID",
        "METRIC_ID",
        "NO_UTILIZED",
        "NO_ENTITLED",
        "CALENDAR_MONTH",
        "SOLUTION_AREA_KEY"
      ],
      "responseSaField": "SOLUTION_AREA_KEY",
      "requiredGuFields": [
        "GLOBAL_ULTIMATE_ID"
      ],
      "requiresAccount": true,
      "allowGu": false,
      "allowAllSa": true,
      "allowAllMetrics": true,
      "paginate": true,
      "pageSize": 24,
      "paginationVerified": true,
      "pagingProtocolEvidence": "Shared Nucleus offset/limit DTO verified by distinct contract pages25 and financial pages500+5; captured per-profile page size retained and repeated-page guard required",
      "dataVerified": true,
      "responseSchemaVerified": true,
      "unavailableRequiredFields": [],
      "unknownMetadataFields": [],
      "provenance": {
        "label": "license-public-utilized-trend",
        "requestEvidence": {
          "harFile": "/Users/woosuk/Downloads/btp2.har",
          "originalUrl": "https://one360.for.sap/api/datablocks/v1/apps/a65523c8-ea3d-4cfb-ada1-7aa8c137998b/datablocks/37e52f92-f27d-432e-bca0-6c33e3871649/fetch-data?version=539",
          "startedDateTime": "2026-11-24T09:52:58.152Z",
          "alterations": [
            "account literal",
            "version546",
            "limit/metadata identity columns"
          ],
          "extraSource": "cache-screens/e688a3dd-8008-42a0-8ae0-0e3d5a6a8548.json#licenseconsumptiontrendchart-30",
          "extraAlteration": "Fields-only projection toexactcurrentchart30 utilized/measured/entitled columns"
        },
        "metadataOnly": false,
        "dataVerifiedAt": "2026-11-28T19:02:21.559Z"
      },
      "semanticVerified": true
    },
    "licensePrivateSnapshot": {
      "request": {
        "appId": "a65523c8-ea3d-4cfb-ada1-7aa8c137998b",
        "host": "one360.for.sap",
        "datablockId": "b5d078cb-d7e2-43bc-8c91-6954054e0862",
        "version": "546",
        "payload": {
          "filters": [
            {
              "connectionOperator": "AND",
              "operator": "AND",
              "properties": {
                "immutable": false,
                "showInFrontend": true
              },
              "values": [
                {
                  "cachedLabels": {},
                  "column": "MEASUREMENT_DATE_SAP_TEXT",
                  "id": "47067afe-9bc1-4bae-a7d7-b420dd2154db",
                  "isDatablockFilter": false,
                  "operator": "IN",
                  "properties": {
                    "immutable": false,
                    "showInFrontend": true
                  },
                  "values": [
                    "${exp:currentMonth}"
                  ],
                  "connectionOperator": "AND",
                  "isNucleusFilter": true,
                  "nucleusFilterId": "nucleus_id_51",
                  "filterBlockId": "runtimeFilterBlock",
                  "resolveOnly": false,
                  "isEntryKeyFilter": false,
                  "isFilledFromContext": true
                }
              ],
              "filterBlockId": "runtimeFilterBlock",
              "isFilledFromContext": false
            }
          ],
          "sortSteps": [
            {
              "alwaysApply": false,
              "column": "MEASUREMENT_DATE_SAP",
              "direction": "DESC",
              "isDatablockSortStep": false,
              "properties": {}
            }
          ],
          "parameterValues": [
            {
              "id": "ec08c5ab-da1a-4dc3-9b54-85bad1b638d4",
              "isDatablockParameterValues": false,
              "parameter": "IP_ACCOUNT_SELECTION",
              "properties": {
                "immutable": false
              },
              "values": [
                "0000163611"
              ],
              "isNucleusParameterValue": true,
              "nucleusParameterId": "nucleus_id_52"
            },
            {
              "id": "12e81eb6-3317-43af-8737-3c25cb597cfb",
              "isDatablockParameterValues": false,
              "parameter": "IP_DASHBOARD_TYPE",
              "properties": {
                "immutable": false
              },
              "values": [
                "SINGLE_CUSTOMER"
              ],
              "isNucleusParameterValue": true,
              "nucleusParameterId": "nucleus_id_53"
            }
          ],
          "columns": [
            "ORDER_FORM_ID",
            "METRIC_ID",
            "UTILIZATION_IN_PERCENT",
            "aggregation-details",
            "SUBSCRIBED",
            "MEASURED",
            "AGGREGATED",
            "DELTA",
            "URL_CUSTOMER_INFO_SHEET",
            "ORDER_TYPE_FOR_HYPERLINK",
            "AGGREGATED_FORM_SQL",
            "AGGREGATED_TO_SQL",
            "CA_METRIC_BILLING_PERIOD_AGGR_FUNC_TXT",
            "IS_METRIC_BILLING_PERIOD_TXT",
            "IS_METRIC_CONSUMPTION_TYPE_TXT",
            "CUSTOMER_ID",
            "FLAG_FOR_FREE",
            "CUSTOMER",
            "CALENDAR_MONTH_YYYYMM"
          ],
          "limit": 20
        },
        "provenance": {
          "harFile": "/Users/woosuk/Downloads/btp2.har",
          "originalUrl": "https://one360.for.sap/api/datablocks/v1/apps/a65523c8-ea3d-4cfb-ada1-7aa8c137998b/datablocks/b5d078cb-d7e2-43bc-8c91-6954054e0862/fetch-data?version=539",
          "startedDateTime": "2026-11-24T09:52:58.154Z",
          "alterations": [
            "account literal",
            "version546",
            "limit/metadata identity columns"
          ]
        }
      },
      "aliases": {},
      "requiredFields": [],
      "responseSaField": null,
      "requiredGuFields": [
        "GLOBAL_ULTIMATE_ID"
      ],
      "requiresAccount": true,
      "allowGu": false,
      "allowAllSa": false,
      "allowAllMetrics": false,
      "paginate": true,
      "pageSize": 20,
      "paginationVerified": true,
      "pagingProtocolEvidence": "Shared Nucleus offset/limit DTO verified by distinct contract pages25 and financial pages500+5; captured per-profile page size retained and repeated-page guard required",
      "dataVerified": true,
      "responseSchemaVerified": true,
      "unavailableRequiredFields": [],
      "unknownMetadataFields": [],
      "provenance": {
        "label": "license-private-snapshot",
        "requestEvidence": {
          "harFile": "/Users/woosuk/Downloads/btp2.har",
          "originalUrl": "https://one360.for.sap/api/datablocks/v1/apps/a65523c8-ea3d-4cfb-ada1-7aa8c137998b/datablocks/b5d078cb-d7e2-43bc-8c91-6954054e0862/fetch-data?version=539",
          "startedDateTime": "2026-11-24T09:52:58.154Z",
          "alterations": [
            "account literal",
            "version546",
            "limit/metadata identity columns"
          ]
        },
        "metadataOnly": false,
        "dataVerifiedAt": "2026-11-28T18:28:03.655Z"
      }
    },
    "systems": {
      "request": {
        "appId": "a65523c8-ea3d-4cfb-ada1-7aa8c137998b",
        "host": "one360.for.sap",
        "datablockId": "bbb0b100-8dc5-42de-9cb5-94dd0052763c",
        "version": "546",
        "payload": {
          "filters": [
            {
              "connectionOperator": "AND",
              "operator": "AND",
              "properties": {
                "immutable": false,
                "showInFrontend": true
              },
              "values": [
                {
                  "column": "SOLUTION_AREA_ID",
                  "operator": "IN",
                  "values": [
                    "SADA.2026"
                  ],
                  "isFilledFromContext": true,
                  "filterBlockId": "runtimeFilterBlock",
                  "isDatablockFilter": false,
                  "connectionOperator": "AND",
                  "isNucleusFilter": true,
                  "nucleusFilterId": "nucleus_id_0"
                }
              ],
              "filterBlockId": "runtimeFilterBlock",
              "isFilledFromContext": false
            }
          ],
          "sortSteps": [
            {
              "alwaysApply": true,
              "column": "TENANT_INSTALLATION_NUMBER",
              "direction": "DESC",
              "isDatablockSortStep": false,
              "properties": {}
            }
          ],
          "parameterValues": [
            {
              "id": "3b6eba66-ddbb-40f3-a34e-99a7dcc5101b",
              "isDatablockParameterValues": false,
              "parameter": "IP_ACCOUNT_SELECTION",
              "properties": {
                "immutable": false
              },
              "values": [
                "0000163611"
              ],
              "isNucleusParameterValue": true,
              "nucleusParameterId": "nucleus_id_0"
            },
            {
              "id": "2d128cb1-573a-4aa9-aa43-8ff089b8f9c9",
              "isDatablockParameterValues": false,
              "parameter": "IP_DASHBOARD_TYPE",
              "properties": {
                "immutable": false
              },
              "values": [
                "SINGLE_CUSTOMER"
              ],
              "isNucleusParameterValue": true,
              "nucleusParameterId": "nucleus_id_1"
            }
          ],
          "limit": 20,
          "columns": [
            "TENANT_INSTALLATION_NUMBER",
            "TENANT_ID",
            "SYSTEM_ID",
            "SYSTEM_ROLE_ID",
            "ENTITLEMENT_SET_ID",
            "LIFECYCLE_STATUS",
            "BUSINESS_TYPE",
            "EXTERNAL_ID",
            "EXTERNAL_DESCRIPTION",
            "HAS_EU_DATA_PROTECTION",
            "IS_BLOCKED_DUE_TO_CONTRACT_TER",
            "CUSTOMER_ID",
            "CUSTOMER",
            "GLOBAL_ULTIMATE_ID",
            "GLOBAL_ULTIMATE",
            "EXTERNAL_NAME",
            "DATA_CENTER_ID",
            "SYSTEM_ROLE",
            "SOLUTION_AREA_ID",
            "SOLUTION_AREA"
          ]
        },
        "provenance": {
          "currentScreen": "b10b5e3a-387f-4ca4-9ec6-f97b34e6f5fa",
          "currentWidget": "cloudsystemstable",
          "evidence": "current-cache546-inline-definition-not-wire-request",
          "serializerSource": "existing HAR parameter wrapper + existing makeFilterBlock",
          "alterations": [
            "resolvedaccountSamsung/typeSINGLE_CUSTOMER/currencyEUR",
            "authScenario forceUndefined omitted percurrentUI",
            "optional unselected dynamicfilters omitted",
            "limit20",
            "showncols+metadataidentity/output projection"
          ],
          "extraAlteration": "Published legacy output projection, columns fromcurrentservermetadata and capturedSAfilter value SADA.2026"
        }
      },
      "aliases": {
        "Account_ID": "CUSTOMER_ID",
        "Account": "CUSTOMER",
        "GU_Account_ID": "GLOBAL_ULTIMATE_ID",
        "TenantInstallationNumber": "TENANT_INSTALLATION_NUMBER",
        "Tenant": "TENANT_ID",
        "System": "SYSTEM_ID",
        "Entitlement_Set_ID": "ENTITLEMENT_SET_ID",
        "LifecycleStatus": "LIFECYCLE_STATUS",
        "BusinessType": "BUSINESS_TYPE",
        "System_Role_ID": "SYSTEM_ROLE_ID",
        "ExternalName": "EXTERNAL_NAME",
        "Data_Center_ID": "DATA_CENTER_ID",
        "EUDataProtectionIndicator": "HAS_EU_DATA_PROTECTION",
        "Tenant_is_Blocked_Due_To_Contract_Termination_Flag": "IS_BLOCKED_DUE_TO_CONTRACT_TER"
      },
      "requiredFields": [
        "CUSTOMER_ID",
        "CUSTOMER",
        "GLOBAL_ULTIMATE_ID",
        "TENANT_INSTALLATION_NUMBER",
        "TENANT_ID",
        "SYSTEM_ID",
        "ENTITLEMENT_SET_ID",
        "LIFECYCLE_STATUS",
        "BUSINESS_TYPE",
        "SYSTEM_ROLE_ID",
        "EXTERNAL_NAME",
        "DATA_CENTER_ID",
        "HAS_EU_DATA_PROTECTION",
        "IS_BLOCKED_DUE_TO_CONTRACT_TER",
        "SOLUTION_AREA_ID"
      ],
      "responseSaField": "SOLUTION_AREA_ID",
      "requiredGuFields": [
        "GLOBAL_ULTIMATE_ID"
      ],
      "requiresAccount": true,
      "allowGu": true,
      "allowAllSa": true,
      "allowAllMetrics": false,
      "paginate": true,
      "pageSize": 20,
      "paginationVerified": true,
      "pagingProtocolEvidence": "Shared Nucleus offset/limit DTO verified by distinct contract pages25 and financial pages500+5; captured per-profile page size retained and repeated-page guard required",
      "dataVerified": true,
      "responseSchemaVerified": true,
      "unavailableRequiredFields": [],
      "unknownMetadataFields": [],
      "provenance": {
        "label": "systems-cloud-sa-guard-SADA-2026",
        "requestEvidence": {
          "currentScreen": "b10b5e3a-387f-4ca4-9ec6-f97b34e6f5fa",
          "currentWidget": "cloudsystemstable",
          "evidence": "current-cache546-inline-definition-not-wire-request",
          "serializerSource": "existing HAR parameter wrapper + existing makeFilterBlock",
          "alterations": [
            "resolvedaccountSamsung/typeSINGLE_CUSTOMER/currencyEUR",
            "authScenario forceUndefined omitted percurrentUI",
            "optional unselected dynamicfilters omitted",
            "limit20",
            "showncols+metadataidentity/output projection"
          ],
          "extraAlteration": "Published legacy output projection, columns fromcurrentservermetadata and capturedSAfilter value SADA.2026"
        },
        "metadataOnly": false,
        "dataVerifiedAt": "2026-11-28T19:16:56.761Z"
      },
      "guValidation": {
        "source": "systems-gu-validation-summary.json",
        "version": "546",
        "guId": "0000160755",
        "scope": "GU_CUSTOMER; customer filter omitted; raw GLOBAL_ULTIMATE_ID and SA verified"
      }
    },
    "entitlementSets": {
      "request": {
        "appId": "a65523c8-ea3d-4cfb-ada1-7aa8c137998b",
        "host": "one360.for.sap",
        "datablockId": "6fa5f354-14ad-4862-80e4-aaee5a5ca12e",
        "version": "546",
        "payload": {
          "filters": [
            {
              "connectionOperator": "AND",
              "operator": "AND",
              "properties": {
                "immutable": false,
                "showInFrontend": true
              },
              "values": [
                {
                  "column": "SOLUTION_AREA_ID",
                  "operator": "IN",
                  "values": [
                    "SADA.2026",
                    "SABTP.2026"
                  ],
                  "isFilledFromContext": true,
                  "filterBlockId": "runtimeFilterBlock",
                  "isDatablockFilter": false,
                  "connectionOperator": "AND",
                  "isNucleusFilter": true,
                  "nucleusFilterId": "nucleus_id_0"
                }
              ],
              "filterBlockId": "runtimeFilterBlock",
              "isFilledFromContext": false
            }
          ],
          "sortSteps": [
            {
              "alwaysApply": true,
              "column": "ENTITLEMENT_SET_CREATION_DT",
              "direction": "DESC",
              "isDatablockSortStep": false,
              "properties": {}
            }
          ],
          "parameterValues": [
            {
              "id": "530b0888-14da-42be-bd24-fc3e56fb7abc",
              "isDatablockParameterValues": false,
              "parameter": "IP_ACCOUNT_SELECTION",
              "properties": {
                "immutable": false
              },
              "values": [
                "0000163611"
              ],
              "isNucleusParameterValue": true,
              "nucleusParameterId": "nucleus_id_0"
            },
            {
              "id": "d1f3c136-293f-42cb-a178-679671bce265",
              "isDatablockParameterValues": false,
              "parameter": "IP_DASHBOARD_TYPE",
              "properties": {
                "immutable": false
              },
              "values": [
                "SINGLE_CUSTOMER"
              ],
              "isNucleusParameterValue": true,
              "nucleusParameterId": "nucleus_id_1"
            }
          ],
          "limit": 20,
          "columns": [
            "ENTITLEMENT_SET_ID",
            "ORIGIN",
            "default",
            "ENTITLEMENT_SET_TYPE",
            "ENTITLEMENT_SET_CREATION_DT",
            "CUSTOMER_ID",
            "CUSTOMER",
            "GLOBAL_ULTIMATE_ID",
            "GLOBAL_ULTIMATE"
          ]
        },
        "provenance": {
          "currentScreen": "51bd4ae4-d73d-4e7d-acc6-9671f56b6120",
          "currentWidget": "entitlementdetails",
          "evidence": "current-cache546-inline-definition-not-wire-request",
          "serializerSource": "existing HAR parameter wrapper + existing makeFilterBlock",
          "alterations": [
            "resolvedaccountSamsung/typeSINGLE_CUSTOMER/currencyEUR",
            "authScenario forceUndefined omitted percurrentUI",
            "optional unselected dynamicfilters omitted",
            "limit20",
            "showncols+metadataidentity/output projection"
          ]
        }
      },
      "aliases": {},
      "requiredFields": [],
      "responseSaField": null,
      "requiredGuFields": [
        "GLOBAL_ULTIMATE_ID"
      ],
      "requiresAccount": true,
      "allowGu": false,
      "allowAllSa": false,
      "allowAllMetrics": false,
      "paginate": true,
      "pageSize": 20,
      "paginationVerified": true,
      "pagingProtocolEvidence": "Shared Nucleus offset/limit DTO verified by distinct contract pages25 and financial pages500+5; captured per-profile page size retained and repeated-page guard required",
      "dataVerified": true,
      "responseSchemaVerified": true,
      "unavailableRequiredFields": [],
      "unknownMetadataFields": [],
      "provenance": {
        "label": "entitlement-sets",
        "requestEvidence": {
          "currentScreen": "51bd4ae4-d73d-4e7d-acc6-9671f56b6120",
          "currentWidget": "entitlementdetails",
          "evidence": "current-cache546-inline-definition-not-wire-request",
          "serializerSource": "existing HAR parameter wrapper + existing makeFilterBlock",
          "alterations": [
            "resolvedaccountSamsung/typeSINGLE_CUSTOMER/currencyEUR",
            "authScenario forceUndefined omitted percurrentUI",
            "optional unselected dynamicfilters omitted",
            "limit20",
            "showncols+metadataidentity/output projection"
          ]
        },
        "metadataOnly": false,
        "dataVerifiedAt": "2026-11-28T18:37:44.709Z"
      }
    },
    "oppCloud": {
      "request": {
        "appId": "a65523c8-ea3d-4cfb-ada1-7aa8c137998b",
        "host": "one360.for.sap",
        "datablockId": "9b73a239-410a-4842-8522-200d5f58b35b",
        "version": "546",
        "payload": {
          "filters": [
            {
              "connectionOperator": "AND",
              "operator": "AND",
              "properties": {
                "immutable": false,
                "showInFrontend": true
              },
              "values": [
                {
                  "column": "SOLUTION_AREA_ID",
                  "operator": "IN",
                  "values": [
                    "SADA.2026",
                    "SABTP.2026"
                  ],
                  "isFilledFromContext": true,
                  "filterBlockId": "runtimeFilterBlock",
                  "isDatablockFilter": false,
                  "connectionOperator": "AND",
                  "isNucleusFilter": true,
                  "nucleusFilterId": "nucleus_id_0"
                },
                {
                  "column": "DRM_CATEGORY",
                  "operator": "IN",
                  "values": [
                    "Booked/Won",
                    "Committed",
                    "Probable",
                    "Upside"
                  ],
                  "isFilledFromContext": true,
                  "filterBlockId": "runtimeFilterBlock",
                  "isDatablockFilter": false,
                  "connectionOperator": "AND",
                  "isNucleusFilter": true,
                  "nucleusFilterId": "nucleus_id_1"
                },
                {
                  "column": "CLOSING_YEAR_QUARTER",
                  "operator": "IN",
                  "values": [
                    "${exp:currentQuarter}",
                    "${exp:currentQuarter+3M}",
                    "${exp:currentQuarter+6M}",
                    "${exp:currentQuarter+9M}"
                  ],
                  "isFilledFromContext": true,
                  "filterBlockId": "runtimeFilterBlock",
                  "isDatablockFilter": false,
                  "connectionOperator": "AND",
                  "isNucleusFilter": true,
                  "nucleusFilterId": "nucleus_id_2"
                },
                {
                  "column": "REVENUE_TYPE",
                  "operator": "IN",
                  "values": [
                    "New Software"
                  ],
                  "isFilledFromContext": true,
                  "filterBlockId": "runtimeFilterBlock",
                  "isDatablockFilter": false,
                  "connectionOperator": "AND",
                  "isNucleusFilter": true,
                  "nucleusFilterId": "nucleus_id_3"
                }
              ],
              "filterBlockId": "runtimeFilterBlock",
              "isFilledFromContext": false
            }
          ],
          "sortSteps": [],
          "parameterValues": [
            {
              "id": "0150a016-6c76-4646-be8a-91707a404621",
              "isDatablockParameterValues": false,
              "parameter": "IP_ACCOUNT_SELECTION",
              "properties": {
                "immutable": false
              },
              "values": [
                "0000163611"
              ],
              "isNucleusParameterValue": true,
              "nucleusParameterId": "nucleus_id_0"
            },
            {
              "id": "e509c4b5-dd82-45fc-8dab-25481ce64c32",
              "isDatablockParameterValues": false,
              "parameter": "IP_DASHBOARD_TYPE",
              "properties": {
                "immutable": false
              },
              "values": [
                "SINGLE_CUSTOMER"
              ],
              "isNucleusParameterValue": true,
              "nucleusParameterId": "nucleus_id_1"
            },
            {
              "id": "c11678a8-0169-43a4-9d94-22f17b9c1335",
              "isDatablockParameterValues": false,
              "parameter": "IP_CURRENCY",
              "properties": {
                "immutable": false
              },
              "values": [
                "EUR"
              ],
              "isNucleusParameterValue": true,
              "nucleusParameterId": "nucleus_id_42"
            }
          ],
          "limit": 20,
          "columns": [
            "OPPORTUNITY_ID",
            "OPPORTUNITY",
            "OPPORTUNITY_STATUS",
            "OPPORTUNITY_ORIGIN",
            "OPPORTUNITY_OWNER",
            "DRM_CATEGORY",
            "CLOSING_DATE",
            "CLOSING_YEAR_QUARTER",
            "DEAL_SCORE",
            "OPPORTUNITY_COMMENT_CHANGE_DATE",
            "LAST_CHANGE_DATE",
            "CLOUD_NEW_ACV_FLEX_FINANCIAL_RESTRICTED",
            "ADRM_IMPACT_PERCENT_FINANCIAL_RESTRICTED",
            "ADRM_IMPACT_ACV_FLEX_FINANCIAL_RESTRICTED",
            "UPSIDE_IMPACT_PERCENT_FINANCIAL_RESTRICTED",
            "UPSIDE_IMPACT_ACV_FLEX_FINANCIAL_RESTRICTED",
            "OPPORTUNITY_PHASE",
            "content-recommendations",
            "CUSTOMER_ID",
            "CUSTOMER",
            "GLOBAL_ULTIMATE_ID",
            "GLOBAL_ULTIMATE",
            "OPPORTUNITY_OWNER_USER_ID",
            "SOLUTION_AREA_ID",
            "SUB_SOLUTION_AREA",
            "CHANNEL_PARTNER",
            "SAP_MASTER_CODE",
            "REVENUE_TYPE",
            "FLEX_CURRENCY"
          ]
        },
        "provenance": {
          "currentScreen": "695786c5-fd9a-4ac0-bf3a-87a5517816b4",
          "currentWidget": "cloudopportunitiestable",
          "evidence": "current-cache546-inline-definition-not-wire-request",
          "serializerSource": "existing HAR parameter wrapper + existing makeFilterBlock",
          "alterations": [
            "resolvedaccountSamsung/typeSINGLE_CUSTOMER/currencyEUR",
            "authScenario forceUndefined omitted percurrentUI",
            "optional unselected dynamicfilters omitted",
            "limit20",
            "showncols+metadataidentity/output projection"
          ],
          "extraAlteration": "Published legacy output projection, columns only fromcurrentservermetadata"
        }
      },
      "aliases": {
        "Account_ID": "CUSTOMER_ID",
        "OpportunityID": "OPPORTUNITY_ID",
        "OpportunityDescription": "OPPORTUNITY",
        "OppStatus": "OPPORTUNITY_STATUS",
        "DRMCategory": "DRM_CATEGORY",
        "ClosingDateFactSource": "CLOSING_DATE",
        "Year_Quarter": "CLOSING_YEAR_QUARTER",
        "Cloud_New_ACV_Financial_Restricted": "CLOUD_NEW_ACV_FLEX_FINANCIAL_RESTRICTED",
        "OppOwner": "OPPORTUNITY_OWNER",
        "SAP_MasterCode_title": "SAP_MASTER_CODE",
        "Channel_Partner": "CHANNEL_PARTNER",
        "Solution_Area_ID": "SOLUTION_AREA_ID",
        "Sub_Solution_Area": "SUB_SOLUTION_AREA"
      },
      "requiredFields": [
        "CUSTOMER_ID",
        "OPPORTUNITY_ID",
        "OPPORTUNITY",
        "OPPORTUNITY_STATUS",
        "DRM_CATEGORY",
        "CLOSING_DATE",
        "CLOSING_YEAR_QUARTER",
        "CLOUD_NEW_ACV_FLEX_FINANCIAL_RESTRICTED",
        "OPPORTUNITY_OWNER",
        "SAP_MASTER_CODE",
        "CHANNEL_PARTNER",
        "SOLUTION_AREA_ID",
        "SUB_SOLUTION_AREA"
      ],
      "responseSaField": "SOLUTION_AREA_ID",
      "requiredGuFields": [
        "GLOBAL_ULTIMATE_ID"
      ],
      "requiresAccount": true,
      "allowGu": false,
      "allowAllSa": true,
      "allowAllMetrics": false,
      "paginate": true,
      "pageSize": 20,
      "paginationVerified": true,
      "pagingProtocolEvidence": "Shared Nucleus offset/limit DTO verified by distinct contract pages25 and financial pages500+5; captured per-profile page size retained and repeated-page guard required",
      "dataVerified": true,
      "responseSchemaVerified": true,
      "unavailableRequiredFields": [],
      "unknownMetadataFields": [],
      "provenance": {
        "label": "opportunities-cloud-published",
        "requestEvidence": {
          "currentScreen": "695786c5-fd9a-4ac0-bf3a-87a5517816b4",
          "currentWidget": "cloudopportunitiestable",
          "evidence": "current-cache546-inline-definition-not-wire-request",
          "serializerSource": "existing HAR parameter wrapper + existing makeFilterBlock",
          "alterations": [
            "resolvedaccountSamsung/typeSINGLE_CUSTOMER/currencyEUR",
            "authScenario forceUndefined omitted percurrentUI",
            "optional unselected dynamicfilters omitted",
            "limit20",
            "showncols+metadataidentity/output projection"
          ],
          "extraAlteration": "Published legacy output projection, columns only fromcurrentservermetadata"
        },
        "metadataOnly": false,
        "dataVerifiedAt": "2026-11-28T18:40:06.909Z"
      }
    },
    "oppOnprem": {
      "request": {
        "appId": "a65523c8-ea3d-4cfb-ada1-7aa8c137998b",
        "host": "one360.for.sap",
        "datablockId": "032c5ff3-fdf9-4a3f-bcab-8bb090edd9de",
        "version": "546",
        "payload": {
          "filters": [
            {
              "connectionOperator": "AND",
              "operator": "AND",
              "properties": {
                "immutable": false,
                "showInFrontend": true
              },
              "values": [
                {
                  "column": "SOLUTION_AREA_ID",
                  "operator": "IN",
                  "values": [
                    "SADA.2026",
                    "SABTP.2026"
                  ],
                  "isFilledFromContext": true,
                  "filterBlockId": "runtimeFilterBlock",
                  "isDatablockFilter": false,
                  "connectionOperator": "AND",
                  "isNucleusFilter": true,
                  "nucleusFilterId": "nucleus_id_0"
                },
                {
                  "column": "DRM_CATEGORY",
                  "operator": "IN",
                  "values": [
                    "Upside",
                    "Booked/Won",
                    "Probable",
                    "Committed"
                  ],
                  "isFilledFromContext": true,
                  "filterBlockId": "runtimeFilterBlock",
                  "isDatablockFilter": false,
                  "connectionOperator": "AND",
                  "isNucleusFilter": true,
                  "nucleusFilterId": "nucleus_id_1"
                },
                {
                  "column": "YEAR_QUARTER",
                  "operator": "IN",
                  "values": [
                    "${exp:currentQuarter}",
                    "${exp:currentQuarter+3M}",
                    "${exp:currentQuarter+6M}",
                    "${exp:currentQuarter+9M}"
                  ],
                  "isFilledFromContext": true,
                  "filterBlockId": "runtimeFilterBlock",
                  "isDatablockFilter": false,
                  "connectionOperator": "AND",
                  "isNucleusFilter": true,
                  "nucleusFilterId": "nucleus_id_2"
                },
                {
                  "column": "SOURCE",
                  "operator": "IN",
                  "values": [
                    "On Premise"
                  ],
                  "isFilledFromContext": true,
                  "filterBlockId": "runtimeFilterBlock",
                  "isDatablockFilter": false,
                  "connectionOperator": "AND",
                  "isNucleusFilter": true,
                  "nucleusFilterId": "nucleus_id_3"
                }
              ],
              "filterBlockId": "runtimeFilterBlock",
              "isFilledFromContext": false
            }
          ],
          "sortSteps": [],
          "parameterValues": [
            {
              "id": "e585ec67-6c93-4694-8493-253bd3e25c9c",
              "isDatablockParameterValues": false,
              "parameter": "IP_ACCOUNT_SELECTION",
              "properties": {
                "immutable": false
              },
              "values": [
                "0000163611"
              ],
              "isNucleusParameterValue": true,
              "nucleusParameterId": "nucleus_id_0"
            },
            {
              "id": "b9ad7b1e-50ae-4a03-9259-ce038c67ef0c",
              "isDatablockParameterValues": false,
              "parameter": "IP_DASHBOARD_TYPE",
              "properties": {
                "immutable": false
              },
              "values": [
                "SINGLE_CUSTOMER"
              ],
              "isNucleusParameterValue": true,
              "nucleusParameterId": "nucleus_id_1"
            },
            {
              "id": "d308792f-970e-44d8-b082-193ed3c00aa4",
              "isDatablockParameterValues": false,
              "parameter": "IP_CURRENCY",
              "properties": {
                "immutable": false
              },
              "values": [
                "EUR"
              ],
              "isNucleusParameterValue": true,
              "nucleusParameterId": "nucleus_id_42"
            }
          ],
          "limit": 20,
          "columns": [
            "OPPORTUNITY_ID",
            "OPPORTUNITY",
            "OPPORTUNITY_STATUS",
            "OPPORTUNITY_ORIGIN",
            "DISTRIBUTION_CHANNEL",
            "logical-product-list-1",
            "OPPORTUNITY_OWNER",
            "DRM_CATEGORY",
            "CLOSING_DATE",
            "expected-revenue",
            "CUSTOMER_ID",
            "CUSTOMER",
            "GLOBAL_ULTIMATE_ID",
            "GLOBAL_ULTIMATE",
            "OPPORTUNITY_OWNER_USER_ID",
            "REVENUE_UNWEIGHTED_AFTER_SPLIT_MC_FLEX_FINANCIAL_RESTRICTED",
            "YEAR_QUARTER",
            "SOLUTION_AREA_ID",
            "SUB_SOLUTION_AREA",
            "SAP_MASTER_CODE",
            "REVENUE_UNWEIGHTED_AFTER_SPLIT_MC_EUR_FINANCIAL_RESTRICTED"
          ]
        },
        "provenance": {
          "currentScreen": "bd72e45b-826a-4a0d-a2c0-d3bde6c7c001",
          "currentWidget": "ciwonpremiseopportunitiestable",
          "evidence": "current-cache546-inline-definition-not-wire-request",
          "serializerSource": "existing HAR parameter wrapper + existing makeFilterBlock",
          "alterations": [
            "resolvedaccountSamsung/typeSINGLE_CUSTOMER/currencyEUR",
            "authScenario forceUndefined omitted percurrentUI",
            "optional unselected dynamicfilters omitted",
            "limit20",
            "showncols+metadataidentity/output projection"
          ],
          "extraAlteration": "Published legacy output projection, columns only fromcurrentservermetadata"
        }
      },
      "aliases": {
        "Account_ID": "CUSTOMER_ID",
        "OpportunityID": "OPPORTUNITY_ID",
        "OpportunityDescription": "OPPORTUNITY",
        "Sub_Solution_Area": "SUB_SOLUTION_AREA",
        "OppStatus": "OPPORTUNITY_STATUS",
        "DRMCategory": "DRM_CATEGORY",
        "ClosingDate": "CLOSING_DATE",
        "Year_Quarter": "YEAR_QUARTER",
        "RevenueUnweightedAfterSplit_MC_Financial_Restricted": "REVENUE_UNWEIGHTED_AFTER_SPLIT_MC_EUR_FINANCIAL_RESTRICTED",
        "Opp_Owner": "OPPORTUNITY_OWNER",
        "SAP_MasterCode_title": "SAP_MASTER_CODE",
        "Solution_Area_ID": "SOLUTION_AREA_ID"
      },
      "requiredFields": [
        "CUSTOMER_ID",
        "OPPORTUNITY_ID",
        "OPPORTUNITY",
        "SUB_SOLUTION_AREA",
        "OPPORTUNITY_STATUS",
        "DRM_CATEGORY",
        "CLOSING_DATE",
        "YEAR_QUARTER",
        "REVENUE_UNWEIGHTED_AFTER_SPLIT_MC_EUR_FINANCIAL_RESTRICTED",
        "OPPORTUNITY_OWNER",
        "SAP_MASTER_CODE",
        "SOLUTION_AREA_ID"
      ],
      "responseSaField": "SOLUTION_AREA_ID",
      "requiredGuFields": [
        "GLOBAL_ULTIMATE_ID"
      ],
      "requiresAccount": true,
      "allowGu": false,
      "allowAllSa": true,
      "allowAllMetrics": false,
      "paginate": true,
      "pageSize": 20,
      "paginationVerified": true,
      "pagingProtocolEvidence": "Shared Nucleus offset/limit DTO verified by distinct contract pages25 and financial pages500+5; captured per-profile page size retained and repeated-page guard required",
      "dataVerified": true,
      "responseSchemaVerified": true,
      "unavailableRequiredFields": [],
      "unknownMetadataFields": [],
      "provenance": {
        "label": "opportunities-onprem-published",
        "requestEvidence": {
          "currentScreen": "bd72e45b-826a-4a0d-a2c0-d3bde6c7c001",
          "currentWidget": "ciwonpremiseopportunitiestable",
          "evidence": "current-cache546-inline-definition-not-wire-request",
          "serializerSource": "existing HAR parameter wrapper + existing makeFilterBlock",
          "alterations": [
            "resolvedaccountSamsung/typeSINGLE_CUSTOMER/currencyEUR",
            "authScenario forceUndefined omitted percurrentUI",
            "optional unselected dynamicfilters omitted",
            "limit20",
            "showncols+metadataidentity/output projection"
          ],
          "extraAlteration": "Published legacy output projection, columns only fromcurrentservermetadata"
        },
        "metadataOnly": false,
        "dataVerifiedAt": "2026-11-28T18:40:09.879Z"
      }
    },
    "oppService": {
      "request": {
        "appId": "a65523c8-ea3d-4cfb-ada1-7aa8c137998b",
        "host": "one360.for.sap",
        "datablockId": "19c9199d-f353-4225-bada-ad3483b2f60a",
        "version": "546",
        "payload": {
          "filters": [
            {
              "connectionOperator": "AND",
              "operator": "AND",
              "properties": {
                "immutable": false,
                "showInFrontend": true
              },
              "values": [
                {
                  "column": "SOLUTION_AREA_ID",
                  "operator": "IN",
                  "values": [
                    "SADA.2026",
                    "SABTP.2026"
                  ],
                  "isFilledFromContext": true,
                  "filterBlockId": "runtimeFilterBlock",
                  "isDatablockFilter": false,
                  "connectionOperator": "AND",
                  "isNucleusFilter": true,
                  "nucleusFilterId": "nucleus_id_0"
                },
                {
                  "column": "YEAR_QUARTER",
                  "operator": "IN",
                  "values": [
                    "${exp:currentQuarter}",
                    "${exp:currentQuarter+3M}",
                    "${exp:currentQuarter+6M}",
                    "${exp:currentQuarter+9M}"
                  ],
                  "isFilledFromContext": true,
                  "filterBlockId": "runtimeFilterBlock",
                  "isDatablockFilter": false,
                  "connectionOperator": "AND",
                  "isNucleusFilter": true,
                  "nucleusFilterId": "nucleus_id_1"
                }
              ],
              "filterBlockId": "runtimeFilterBlock",
              "isFilledFromContext": false
            }
          ],
          "sortSteps": [],
          "parameterValues": [
            {
              "id": "5123e18f-a2d5-40c6-a1a9-311c8bc61aee",
              "isDatablockParameterValues": false,
              "parameter": "IP_CURRENCY",
              "properties": {
                "immutable": false
              },
              "values": [
                "EUR"
              ],
              "isNucleusParameterValue": true,
              "nucleusParameterId": "nucleus_id_42"
            },
            {
              "id": "50cf7270-6fb1-4de9-8586-4ed9bd62dc88",
              "isDatablockParameterValues": false,
              "parameter": "IP_ACCOUNT_SELECTION",
              "properties": {
                "immutable": false
              },
              "values": [
                "0000163611"
              ],
              "isNucleusParameterValue": true,
              "nucleusParameterId": "nucleus_id_0"
            },
            {
              "id": "08f5daa5-0415-48be-8ba7-f62eedfcf6db",
              "isDatablockParameterValues": false,
              "parameter": "IP_DASHBOARD_TYPE",
              "properties": {
                "immutable": false
              },
              "values": [
                "SINGLE_CUSTOMER"
              ],
              "isNucleusParameterValue": true,
              "nucleusParameterId": "nucleus_id_1"
            }
          ],
          "limit": 20,
          "columns": [
            "OPPORTUNITY_ID",
            "OPPORTUNITY",
            "OPPORTUNITY_STATUS",
            "OPPORTUNITY_ORIGIN",
            "OPPORTUNITY_OWNER",
            "OPPORTUNITY_PHASE",
            "SERVICES_ACCOUNT_MANAGER",
            "EXECUTIVE_SPONSOR",
            "DRM_CATEGORY",
            "CLOSING_DATE",
            "YEAR_QUARTER",
            "ACV_TRAVEL_FLEX_FINANCIAL_RESTRICTED",
            "TCV_TRAVEL_FLEX_FINANCIAL_RESTRICTED",
            "CUSTOMER_ID",
            "CUSTOMER",
            "GLOBAL_ULTIMATE_ID",
            "GLOBAL_ULTIMATE",
            "OPPORTUNITY_OWNER_USER_ID",
            "SOLUTION_AREA_ID",
            "SAP_MASTER_CODE",
            "CURRENCY"
          ]
        },
        "provenance": {
          "currentScreen": "4d85e0c1-ff55-40a9-8d92-3b7ed6b10005",
          "currentWidget": "serviceopportunitiestable",
          "evidence": "current-cache546-inline-definition-not-wire-request",
          "serializerSource": "existing HAR parameter wrapper + existing makeFilterBlock",
          "alterations": [
            "resolvedaccountSamsung/typeSINGLE_CUSTOMER/currencyEUR",
            "authScenario forceUndefined omitted percurrentUI",
            "optional unselected dynamicfilters omitted",
            "limit20",
            "showncols+metadataidentity/output projection"
          ],
          "extraAlteration": "Published legacy output projection, columns only fromcurrentservermetadata"
        }
      },
      "aliases": {
        "Account_ID": "CUSTOMER_ID",
        "Opportunity_ID": "OPPORTUNITY_ID",
        "Opportunity_Description": "OPPORTUNITY",
        "Opp_Status": "OPPORTUNITY_STATUS",
        "DRM_Category": "DRM_CATEGORY",
        "Opportunity_Closing_Date": "CLOSING_DATE",
        "Year_Quarter_YYYY_Q_Q": "YEAR_QUARTER",
        "Restricted_ACV_Travel_curr_": "ACV_TRAVEL_FLEX_FINANCIAL_RESTRICTED",
        "Opp_Owner": "OPPORTUNITY_OWNER",
        "SAP_MasterCode_title": "SAP_MASTER_CODE",
        "Solution_Area_ID": "SOLUTION_AREA_ID"
      },
      "requiredFields": [
        "CUSTOMER_ID",
        "OPPORTUNITY_ID",
        "OPPORTUNITY",
        "OPPORTUNITY_STATUS",
        "DRM_CATEGORY",
        "CLOSING_DATE",
        "YEAR_QUARTER",
        "ACV_TRAVEL_FLEX_FINANCIAL_RESTRICTED",
        "OPPORTUNITY_OWNER",
        "SAP_MASTER_CODE",
        "SOLUTION_AREA_ID"
      ],
      "responseSaField": "SOLUTION_AREA_ID",
      "requiredGuFields": [
        "GLOBAL_ULTIMATE_ID"
      ],
      "requiresAccount": true,
      "allowGu": false,
      "allowAllSa": true,
      "allowAllMetrics": false,
      "paginate": true,
      "pageSize": 20,
      "paginationVerified": true,
      "pagingProtocolEvidence": "Shared Nucleus offset/limit DTO verified by distinct contract pages25 and financial pages500+5; captured per-profile page size retained and repeated-page guard required",
      "dataVerified": true,
      "responseSchemaVerified": true,
      "unavailableRequiredFields": [],
      "unknownMetadataFields": [],
      "provenance": {
        "label": "opportunities-services-published",
        "requestEvidence": {
          "currentScreen": "4d85e0c1-ff55-40a9-8d92-3b7ed6b10005",
          "currentWidget": "serviceopportunitiestable",
          "evidence": "current-cache546-inline-definition-not-wire-request",
          "serializerSource": "existing HAR parameter wrapper + existing makeFilterBlock",
          "alterations": [
            "resolvedaccountSamsung/typeSINGLE_CUSTOMER/currencyEUR",
            "authScenario forceUndefined omitted percurrentUI",
            "optional unselected dynamicfilters omitted",
            "limit20",
            "showncols+metadataidentity/output projection"
          ],
          "extraAlteration": "Published legacy output projection, columns only fromcurrentservermetadata"
        },
        "metadataOnly": false,
        "dataVerifiedAt": "2026-11-28T18:40:12.833Z"
      }
    },
    "sapTeam": {
      "request": {
        "appId": "a65523c8-ea3d-4cfb-ada1-7aa8c137998b",
        "host": "one360.for.sap",
        "datablockId": "ec37ea18-bd5f-4cd7-a50c-b41017d7e76b",
        "version": "546",
        "payload": {
          "filters": [],
          "sortSteps": [
            {
              "alwaysApply": false,
              "column": "LAST_NAME",
              "direction": "ASC",
              "isDatablockSortStep": false,
              "properties": {}
            }
          ],
          "parameterValues": [
            {
              "id": "51b4bc6e-5458-44a1-8d64-5d64b8e39ad8",
              "isDatablockParameterValues": false,
              "parameter": "IP_ACCOUNT_SELECTION",
              "properties": {
                "immutable": false
              },
              "values": [
                "0000163611"
              ],
              "isNucleusParameterValue": true,
              "nucleusParameterId": "nucleus_id_0"
            },
            {
              "id": "652a0a85-3a70-4320-bbb5-9da32b341ff7",
              "isDatablockParameterValues": false,
              "parameter": "IP_DASHBOARD_TYPE",
              "properties": {
                "immutable": false
              },
              "values": [
                "SINGLE_CUSTOMER"
              ],
              "isNucleusParameterValue": true,
              "nucleusParameterId": "nucleus_id_1"
            }
          ],
          "limit": 20,
          "columns": [
            "EMPLOYEE_FULL_NAME",
            "RELATION",
            "USER_ID",
            "BUSINESS_TELEPHONE_NUMBER",
            "EMAIL_ADDRESS",
            "COUNTRY",
            "IMAGE_BLANK_FIELD",
            "CUSTOMER_ID",
            "CUSTOMER",
            "GLOBAL_ULTIMATE_ID",
            "GLOBAL_ULTIMATE",
            "VALID_FROM_DATE",
            "VALID_TO_DATE"
          ]
        },
        "provenance": {
          "currentScreen": "9a2814bd-1afe-4dd6-af51-a4e4204dfe14",
          "currentWidget": "accountteamtable",
          "evidence": "current-cache546-inline-definition-not-wire-request",
          "serializerSource": "existing HAR parameter wrapper + existing makeFilterBlock",
          "alterations": [
            "resolvedaccountSamsung/typeSINGLE_CUSTOMER/currencyEUR",
            "authScenario forceUndefined omitted percurrentUI",
            "optional unselected dynamicfilters omitted",
            "limit20",
            "showncols+metadataidentity/output projection"
          ],
          "extraAlteration": "Published legacy output projection, columns only fromcurrentservermetadata"
        }
      },
      "aliases": {
        "GU_Account": "GLOBAL_ULTIMATE_ID",
        "Employee_Name": "EMPLOYEE_FULL_NAME",
        "Role": "RELATION",
        "User_ID": "USER_ID",
        "Telephone_Number": "BUSINESS_TELEPHONE_NUMBER",
        "E_Mail_Address": "EMAIL_ADDRESS",
        "Employee_Country_title": "COUNTRY",
        "Valid_From": "VALID_FROM_DATE",
        "Valid_To": "VALID_TO_DATE"
      },
      "requiredFields": [
        "GLOBAL_ULTIMATE_ID",
        "EMPLOYEE_FULL_NAME",
        "RELATION",
        "USER_ID",
        "BUSINESS_TELEPHONE_NUMBER",
        "EMAIL_ADDRESS",
        "COUNTRY",
        "VALID_FROM_DATE",
        "VALID_TO_DATE"
      ],
      "responseSaField": null,
      "requiredGuFields": [
        "GLOBAL_ULTIMATE_ID"
      ],
      "requiresAccount": true,
      "allowGu": false,
      "allowAllSa": true,
      "allowAllMetrics": false,
      "paginate": true,
      "pageSize": 20,
      "paginationVerified": true,
      "pagingProtocolEvidence": "Shared Nucleus offset/limit DTO verified by distinct contract pages25 and financial pages500+5; captured per-profile page size retained and repeated-page guard required",
      "dataVerified": true,
      "responseSchemaVerified": true,
      "unavailableRequiredFields": [],
      "unknownMetadataFields": [],
      "provenance": {
        "label": "sap-account-team-published",
        "requestEvidence": {
          "currentScreen": "9a2814bd-1afe-4dd6-af51-a4e4204dfe14",
          "currentWidget": "accountteamtable",
          "evidence": "current-cache546-inline-definition-not-wire-request",
          "serializerSource": "existing HAR parameter wrapper + existing makeFilterBlock",
          "alterations": [
            "resolvedaccountSamsung/typeSINGLE_CUSTOMER/currencyEUR",
            "authScenario forceUndefined omitted percurrentUI",
            "optional unselected dynamicfilters omitted",
            "limit20",
            "showncols+metadataidentity/output projection"
          ],
          "extraAlteration": "Published legacy output projection, columns only fromcurrentservermetadata"
        },
        "metadataOnly": false,
        "dataVerifiedAt": "2026-11-28T18:40:03.691Z"
      }
    },
    "aiFeature": {
      "request": {
        "host": "one360.for.sap",
        "appId": "a65523c8-ea3d-4cfb-ada1-7aa8c137998b",
        "datablockId": "1e40f831-8451-4a29-b0b7-68caebd8ff47",
        "version": "546",
        "payload": {
          "filters": [
            {
              "connectionOperator": "AND",
              "operator": "AND",
              "properties": {
                "immutable": false,
                "showInFrontend": true
              },
              "values": [
                {
                  "column": "CUSTOMER_ID",
                  "operator": "IN",
                  "values": [
                    "0000163611"
                  ],
                  "isFilledFromContext": true,
                  "filterBlockId": "runtimeFilterBlock",
                  "isDatablockFilter": false,
                  "connectionOperator": "AND",
                  "isNucleusFilter": true,
                  "nucleusFilterId": "nucleus_id_0"
                }
              ],
              "filterBlockId": "runtimeFilterBlock",
              "isFilledFromContext": false
            }
          ],
          "sortSteps": [
            {
              "column": "SNAPSHOT_MONTH",
              "direction": "DESC",
              "alwaysApply": true,
              "properties": {},
              "isDatablockSortStep": false
            }
          ],
          "parameterValues": [
            {
              "parameter": "IP_ACCOUNT_SELECTION",
              "values": [
                "0000163611"
              ],
              "isNucleusParameterValue": true,
              "nucleusParameterId": "p_account"
            },
            {
              "parameter": "IP_DASHBOARD_TYPE",
              "values": [
                "SINGLE_CUSTOMER"
              ],
              "isNucleusParameterValue": true,
              "nucleusParameterId": "p_type"
            }
          ],
          "limit": 50,
          "columns": [
            "CUSTOMER_ID",
            "CUSTOMER",
            "GLOBAL_ULTIMATE_ID",
            "GLOBAL_ULTIMATE",
            "SOLUTION_AREA",
            "SUB_SOLUTION_AREA",
            "AI_FEATURE",
            "AI_TYPE",
            "TRAFFIC",
            "AI_FEATURE_COUNT",
            "SNAPSHOT_MONTH",
            "TENANT_APP_ROLE",
            "ADOPTION_FLAG"
          ],
          "offset": 0
        },
        "provenance": {
          "source": "Exact existing public fetchAiUnits snapshot body with current546 version; fields checked against current active MCP metadata",
          "dataValidation": "pending replay",
          "helper": "one360-datablock-compat.buildRequest(aiFeature)",
          "alterations": [
            "metadataidentitycolumns",
            "limit50"
          ]
        }
      },
      "aliases": {},
      "requiredFields": [
        "CUSTOMER_ID",
        "CUSTOMER",
        "GLOBAL_ULTIMATE_ID",
        "GLOBAL_ULTIMATE",
        "SOLUTION_AREA",
        "SUB_SOLUTION_AREA",
        "AI_FEATURE",
        "AI_TYPE",
        "TRAFFIC",
        "AI_FEATURE_COUNT",
        "SNAPSHOT_MONTH",
        "TENANT_APP_ROLE",
        "ADOPTION_FLAG"
      ],
      "responseSaField": null,
      "requiredGuFields": [
        "GLOBAL_ULTIMATE_ID"
      ],
      "requiresAccount": true,
      "allowGu": false,
      "allowAllSa": false,
      "allowAllMetrics": false,
      "paginate": true,
      "pageSize": 50,
      "paginationVerified": true,
      "pagingProtocolEvidence": "Shared Nucleus offset/limit DTO verified by distinct contract pages25 and financial pages500+5; captured per-profile page size retained and repeated-page guard required",
      "dataVerified": true,
      "responseSchemaVerified": true,
      "unavailableRequiredFields": [],
      "unknownMetadataFields": [],
      "provenance": {
        "label": "aiFeature-profile",
        "requestEvidence": {
          "source": "Exact existing public fetchAiUnits snapshot body with current546 version; fields checked against current active MCP metadata",
          "dataValidation": "pending replay",
          "helper": "one360-datablock-compat.buildRequest(aiFeature)",
          "alterations": [
            "metadataidentitycolumns",
            "limit50"
          ]
        },
        "metadataOnly": false,
        "dataVerifiedAt": "2026-11-28T18:49:46.807Z"
      }
    },
    "aiActiveAcv": {
      "request": {
        "host": "one360.for.sap",
        "appId": "a65523c8-ea3d-4cfb-ada1-7aa8c137998b",
        "datablockId": "99321614-2b95-4747-a905-3a2bf6f0a800",
        "version": "546",
        "payload": {
          "filters": [],
          "sortSteps": [],
          "parameterValues": [
            {
              "parameter": "TARGET_CURRENCY1",
              "values": [
                "EUR"
              ],
              "properties": {
                "immutable": false
              },
              "isDatablockParameterValues": false,
              "isNucleusParameterValue": true
            },
            {
              "parameter": "IP_ACCOUNT_SELECTION",
              "values": [
                "0000163611"
              ],
              "properties": {
                "immutable": false
              },
              "isDatablockParameterValues": false,
              "isNucleusParameterValue": true
            },
            {
              "parameter": "IP_DASHBOARD_TYPE",
              "values": [
                "SINGLE_CUSTOMER"
              ],
              "properties": {
                "immutable": false
              },
              "isDatablockParameterValues": false,
              "isNucleusParameterValue": true
            }
          ],
          "columns": [
            "total-active-acv-selected-customer-1",
            "total-active-average-acv-overall-customer-1",
            "TARGET_CURRENCY",
            "CUSTOMER_ID",
            "CUSTOMER"
          ],
          "offset": 0,
          "limit": 50
        },
        "provenance": {
          "source": "existing captured ai360-payload.js builder (Nov12/Nov22) + current546 metadata",
          "dataValidation": "current546 real replay",
          "profile": "aiActiveAcv",
          "helper": "/private/tmp/one360-remap-20261129/claude-scripts-staged/one360-datablock-compat.js",
          "alterations": [
            "identity columns fromcurrentmetadata",
            "limit50"
          ]
        }
      },
      "aliases": {},
      "requiredFields": [
        "total-active-acv-selected-customer-1",
        "total-active-average-acv-overall-customer-1",
        "TARGET_CURRENCY",
        "CUSTOMER_ID",
        "CUSTOMER"
      ],
      "requiresAccount": true,
      "allowGu": false,
      "allowAllSa": false,
      "allowAllMetrics": false,
      "paginate": true,
      "pageSize": 50,
      "paginationVerified": true,
      "dataVerified": true,
      "responseSchemaVerified": true,
      "provenance": {
        "source": "existing captured ai360-payload.js builder (Nov12/Nov22) + current546 metadata",
        "dataValidation": "current546 real replay",
        "profile": "aiActiveAcv",
        "helper": "/private/tmp/one360-remap-20261129/claude-scripts-staged/one360-datablock-compat.js",
        "alterations": [
          "identity columns fromcurrentmetadata",
          "limit50"
        ]
      }
    },
    "aiConsumedAcv": {
      "request": {
        "host": "one360.for.sap",
        "appId": "a65523c8-ea3d-4cfb-ada1-7aa8c137998b",
        "datablockId": "96a97eb7-8ede-490d-a318-8ff226fcd2cc",
        "version": "546",
        "payload": {
          "filters": [
            {
              "connectionOperator": "AND",
              "operator": "AND",
              "properties": {
                "immutable": false,
                "showInFrontend": true
              },
              "values": [
                {
                  "properties": {
                    "showInFrontend": true,
                    "immutable": false
                  },
                  "column": "SOLUTION_AREA_ID",
                  "operator": "IN",
                  "values": [
                    "SADA.2026"
                  ],
                  "cachedLabels": {},
                  "isDatablockFilter": false,
                  "connectionOperator": "AND",
                  "isNucleusFilter": true,
                  "filterBlockId": "runtimeFilterBlock",
                  "isEntryKeyFilter": false,
                  "isFilledFromContext": true
                },
                {
                  "properties": {
                    "showInFrontend": true,
                    "immutable": false
                  },
                  "column": "month",
                  "operator": "GT_EQ",
                  "values": [
                    "${exp:currentMonth-14M}"
                  ],
                  "cachedLabels": {},
                  "isDatablockFilter": false,
                  "connectionOperator": "AND",
                  "isNucleusFilter": true,
                  "filterBlockId": "runtimeFilterBlock",
                  "isEntryKeyFilter": false,
                  "isFilledFromContext": true
                },
                {
                  "properties": {
                    "showInFrontend": true,
                    "immutable": false
                  },
                  "column": "AI_FLAG",
                  "operator": "IN",
                  "values": [
                    "Yes"
                  ],
                  "cachedLabels": {},
                  "isDatablockFilter": false,
                  "connectionOperator": "AND",
                  "isNucleusFilter": true,
                  "filterBlockId": "runtimeFilterBlock",
                  "isEntryKeyFilter": false,
                  "isFilledFromContext": true
                },
                {
                  "properties": {
                    "showInFrontend": true,
                    "immutable": false
                  },
                  "column": "SCOPE",
                  "operator": "IN",
                  "values": [
                    "Compensation Relevant"
                  ],
                  "cachedLabels": {},
                  "isDatablockFilter": false,
                  "connectionOperator": "AND",
                  "isNucleusFilter": true,
                  "filterBlockId": "runtimeFilterBlock",
                  "isEntryKeyFilter": false,
                  "isFilledFromContext": true
                }
              ],
              "filterBlockId": "runtimeFilterBlock",
              "isFilledFromContext": false
            }
          ],
          "sortSteps": [
            {
              "column": "month",
              "direction": "ASC",
              "alwaysApply": false,
              "properties": {},
              "isDatablockSortStep": false
            }
          ],
          "parameterValues": [
            {
              "parameter": "IP_ACCOUNT_SELECTION",
              "values": [
                "0000163611"
              ],
              "properties": {
                "immutable": false
              },
              "isDatablockParameterValues": false,
              "isNucleusParameterValue": true
            },
            {
              "parameter": "IP_DASHBOARD_TYPE",
              "values": [
                "SINGLE_CUSTOMER"
              ],
              "properties": {
                "immutable": false
              },
              "isDatablockParameterValues": false,
              "isNucleusParameterValue": true
            }
          ],
          "columns": [
            "month",
            "active-acv-1",
            "consumed-acv-1",
            "CONSUMPTION_RATIO",
            "calendar-month-yyyymm",
            "CUSTOMER_ID",
            "CUSTOMER"
          ],
          "offset": 0,
          "limit": 50
        },
        "provenance": {
          "source": "existing captured ai360-payload.js builder (Nov12/Nov22) + current546 metadata",
          "dataValidation": "current546 real replay",
          "profile": "aiConsumedAcv",
          "helper": "/private/tmp/one360-remap-20261129/claude-scripts-staged/one360-datablock-compat.js",
          "alterations": [
            "identity columns fromcurrentmetadata",
            "limit50"
          ]
        }
      },
      "aliases": {},
      "requiredFields": [
        "month",
        "active-acv-1",
        "consumed-acv-1",
        "CONSUMPTION_RATIO",
        "calendar-month-yyyymm",
        "CUSTOMER_ID",
        "CUSTOMER"
      ],
      "requiresAccount": true,
      "allowGu": false,
      "allowAllSa": false,
      "allowAllMetrics": false,
      "paginate": true,
      "pageSize": 50,
      "paginationVerified": true,
      "dataVerified": true,
      "responseSchemaVerified": false,
      "provenance": {
        "source": "existing captured ai360-payload.js builder (Nov12/Nov22) + current546 metadata",
        "dataValidation": "current546 real replay",
        "profile": "aiConsumedAcv",
        "helper": "/private/tmp/one360-remap-20261129/claude-scripts-staged/one360-datablock-compat.js",
        "alterations": [
          "identity columns fromcurrentmetadata",
          "limit50"
        ]
      }
    },
    "aiUsage": {
      "request": {
        "host": "one360.for.sap",
        "appId": "a65523c8-ea3d-4cfb-ada1-7aa8c137998b",
        "datablockId": "3b8e8494-710a-4c28-a9c2-8aaf4df9ee35",
        "version": "546",
        "payload": {
          "filters": [
            {
              "connectionOperator": "AND",
              "operator": "AND",
              "properties": {
                "immutable": false,
                "showInFrontend": true
              },
              "values": [
                {
                  "properties": {
                    "showInFrontend": true,
                    "immutable": false
                  },
                  "column": "TRAFFIC_STATUS",
                  "operator": "IN",
                  "values": [
                    "Traffic"
                  ],
                  "cachedLabels": {},
                  "isDatablockFilter": false,
                  "connectionOperator": "AND",
                  "isNucleusFilter": true,
                  "filterBlockId": "runtimeFilterBlock",
                  "isEntryKeyFilter": false,
                  "isFilledFromContext": true
                }
              ],
              "filterBlockId": "runtimeFilterBlock",
              "isFilledFromContext": false
            }
          ],
          "sortSteps": [],
          "parameterValues": [
            {
              "parameter": "IP_ACCOUNT_SELECTION",
              "values": [
                "0000163611"
              ],
              "properties": {
                "immutable": false
              },
              "isDatablockParameterValues": false,
              "isNucleusParameterValue": true
            },
            {
              "parameter": "IP_DASHBOARD_TYPE",
              "values": [
                "SINGLE_CUSTOMER"
              ],
              "properties": {
                "immutable": false
              },
              "isDatablockParameterValues": false,
              "isNucleusParameterValue": true
            }
          ],
          "columns": [
            "SNAPSHOT_MONTH",
            "AI_TYPE",
            "AI_FEATURE",
            "TRAFFIC",
            "CUSTOMER_ID",
            "CUSTOMER"
          ],
          "offset": 0,
          "limit": 50
        },
        "provenance": {
          "source": "existing captured ai360-payload.js builder (Nov12/Nov22) + current546 metadata",
          "dataValidation": "current546 real replay",
          "profile": "aiUsage",
          "helper": "/private/tmp/one360-remap-20261129/claude-scripts-staged/one360-datablock-compat.js",
          "alterations": [
            "identity columns fromcurrentmetadata",
            "limit50"
          ]
        }
      },
      "aliases": {},
      "requiredFields": [
        "SNAPSHOT_MONTH",
        "AI_TYPE",
        "AI_FEATURE",
        "TRAFFIC",
        "CUSTOMER_ID",
        "CUSTOMER"
      ],
      "requiresAccount": true,
      "allowGu": false,
      "allowAllSa": false,
      "allowAllMetrics": false,
      "paginate": true,
      "pageSize": 50,
      "paginationVerified": true,
      "dataVerified": true,
      "responseSchemaVerified": true,
      "provenance": {
        "source": "existing captured ai360-payload.js builder (Nov12/Nov22) + current546 metadata",
        "dataValidation": "current546 real replay",
        "profile": "aiUsage",
        "helper": "/private/tmp/one360-remap-20261129/claude-scripts-staged/one360-datablock-compat.js",
        "alterations": [
          "identity columns fromcurrentmetadata",
          "limit50"
        ]
      }
    },
    "aiUnitsCharged": {
      "request": {
        "host": "one360.for.sap",
        "appId": "a65523c8-ea3d-4cfb-ada1-7aa8c137998b",
        "datablockId": "c22ebb88-7b70-4f82-b813-804add873499",
        "version": "546",
        "payload": {
          "filters": [
            {
              "connectionOperator": "AND",
              "operator": "AND",
              "properties": {
                "immutable": false,
                "showInFrontend": true
              },
              "values": [
                {
                  "properties": {
                    "showInFrontend": true,
                    "immutable": false
                  },
                  "column": "SOLUTION_AREA_ID",
                  "operator": "IN",
                  "values": [
                    "SADA.2026"
                  ],
                  "cachedLabels": {},
                  "isDatablockFilter": false,
                  "connectionOperator": "AND",
                  "isNucleusFilter": true,
                  "filterBlockId": "runtimeFilterBlock",
                  "isEntryKeyFilter": false,
                  "isFilledFromContext": true
                }
              ],
              "filterBlockId": "runtimeFilterBlock",
              "isFilledFromContext": false
            }
          ],
          "sortSteps": [
            {
              "column": "BILL_FROM_DATE",
              "direction": "DESC",
              "alwaysApply": false,
              "properties": {},
              "isDatablockSortStep": false
            },
            {
              "column": "SUB_SOLUTION_AREA",
              "direction": "ASC",
              "alwaysApply": false,
              "properties": {},
              "isDatablockSortStep": false
            },
            {
              "column": "LOGICAL_PRODUCT",
              "direction": "ASC",
              "alwaysApply": false,
              "properties": {},
              "isDatablockSortStep": false
            },
            {
              "column": "BILL_METRIC_NAME",
              "direction": "ASC",
              "alwaysApply": false,
              "properties": {},
              "isDatablockSortStep": false
            }
          ],
          "parameterValues": [
            {
              "parameter": "IP_ACCOUNT_SELECTION",
              "values": [
                "0000163611"
              ],
              "properties": {
                "immutable": false
              },
              "isDatablockParameterValues": false,
              "isNucleusParameterValue": true
            },
            {
              "parameter": "IP_DASHBOARD_TYPE",
              "values": [
                "SINGLE_CUSTOMER"
              ],
              "properties": {
                "immutable": false
              },
              "isDatablockParameterValues": false,
              "isNucleusParameterValue": true
            }
          ],
          "columns": [
            "BILL_FROM_DATE",
            "SUB_SOLUTION_AREA",
            "LOGICAL_PRODUCT_ID",
            "BILL_METRIC_NAME",
            "BILL_USAGE_UNIT_OF_MEASUREMENT",
            "BILL_USAGE",
            "PACKAGE_ENTITLED_REQUESTS",
            "CHARGES_UNITS",
            "CUSTOMER_ID",
            "CUSTOMER"
          ],
          "offset": 0,
          "limit": 50
        },
        "provenance": {
          "source": "existing captured ai360-payload.js builder (Nov12/Nov22) + current546 metadata",
          "dataValidation": "current546 real replay",
          "profile": "aiUnitsCharged",
          "helper": "/private/tmp/one360-remap-20261129/claude-scripts-staged/one360-datablock-compat.js",
          "alterations": [
            "identity columns fromcurrentmetadata",
            "limit50"
          ]
        }
      },
      "aliases": {},
      "requiredFields": [
        "BILL_FROM_DATE",
        "SUB_SOLUTION_AREA",
        "LOGICAL_PRODUCT_ID",
        "BILL_METRIC_NAME",
        "BILL_USAGE_UNIT_OF_MEASUREMENT",
        "BILL_USAGE",
        "PACKAGE_ENTITLED_REQUESTS",
        "CHARGES_UNITS",
        "CUSTOMER_ID",
        "CUSTOMER"
      ],
      "requiresAccount": true,
      "allowGu": false,
      "allowAllSa": false,
      "allowAllMetrics": false,
      "paginate": true,
      "pageSize": 50,
      "paginationVerified": true,
      "dataVerified": true,
      "responseSchemaVerified": false,
      "provenance": {
        "source": "existing captured ai360-payload.js builder (Nov12/Nov22) + current546 metadata",
        "dataValidation": "current546 real replay",
        "profile": "aiUnitsCharged",
        "helper": "/private/tmp/one360-remap-20261129/claude-scripts-staged/one360-datablock-compat.js",
        "alterations": [
          "identity columns fromcurrentmetadata",
          "limit50"
        ]
      }
    },
    "aiAdoption": {
      "request": {
        "host": "one360.for.sap",
        "appId": "a65523c8-ea3d-4cfb-ada1-7aa8c137998b",
        "datablockId": "40a8136a-e484-45e8-be34-795643c9da2b",
        "version": "546",
        "payload": {
          "filters": [
            {
              "connectionOperator": "AND",
              "operator": "AND",
              "properties": {
                "immutable": false,
                "showInFrontend": true
              },
              "values": [
                {
                  "properties": {
                    "showInFrontend": true,
                    "immutable": false
                  },
                  "column": "account_reference_crm_account_id",
                  "operator": "IN",
                  "values": [
                    "0000163611"
                  ],
                  "cachedLabels": {},
                  "isDatablockFilter": false,
                  "connectionOperator": "AND",
                  "isNucleusFilter": true,
                  "filterBlockId": "runtimeFilterBlock",
                  "isEntryKeyFilter": false,
                  "isFilledFromContext": true
                }
              ],
              "filterBlockId": "runtimeFilterBlock",
              "isFilledFromContext": false
            }
          ],
          "sortSteps": [],
          "parameterValues": [],
          "columns": [
            "ai_roadmap_ai_feature_catalog_items_product_category",
            "ai_roadmap_ai_feature_catalog_items_product",
            "ai_roadmap_ai_feature_catalog_items_name",
            "ai_roadmap_feature_status",
            "ai_roadmap_feature_type",
            "ai_roadmap_deadline",
            "ai_roadmap_responsible",
            "material_identified_name",
            "account_reference_crm_account_id",
            "account_reference_crm_account_name"
          ],
          "offset": 0,
          "limit": 50
        },
        "provenance": {
          "source": "current546 widget40a8136a source filters + current SINGLE_CUSTOMER global-state binding; captured original wrapper retained",
          "sourceFiles": [
            "cache-screens/widget-definitions.json",
            "cache-screens/eecdbf82-4331-48ac-a745-40f033e13f42.json"
          ],
          "singleCustomerBinding": {
            "filterAccountId": "customer_crm_account_id",
            "filterGlobalUltimateId": null
          },
          "correction": "Remove GU filter; prior cached builder incorrectly bound GU filter to customer ID",
          "dataValidation": "pending current corrected profile replay"
        }
      },
      "aliases": {},
      "requiredFields": [
        "ai_roadmap_ai_feature_catalog_items_product_category",
        "ai_roadmap_ai_feature_catalog_items_product",
        "ai_roadmap_ai_feature_catalog_items_name",
        "ai_roadmap_feature_status",
        "ai_roadmap_feature_type",
        "ai_roadmap_deadline",
        "ai_roadmap_responsible",
        "material_identified_name",
        "account_reference_crm_account_id",
        "account_reference_crm_account_name"
      ],
      "requiresAccount": true,
      "allowGu": false,
      "allowAllSa": false,
      "allowAllMetrics": false,
      "paginate": true,
      "pageSize": 50,
      "paginationVerified": true,
      "dataVerified": true,
      "responseSchemaVerified": false,
      "provenance": {
        "source": "current546 widget40a8136a source filters + current SINGLE_CUSTOMER global-state binding; captured original wrapper retained",
        "sourceFiles": [
          "cache-screens/widget-definitions.json",
          "cache-screens/eecdbf82-4331-48ac-a745-40f033e13f42.json"
        ],
        "singleCustomerBinding": {
          "filterAccountId": "customer_crm_account_id",
          "filterGlobalUltimateId": null
        },
        "correction": "Remove GU filter; prior cached builder incorrectly bound GU filter to customer ID",
        "dataValidation": "pending current corrected profile replay"
      }
    },
    "aiContracts": {
      "request": {
        "host": "one360.for.sap",
        "appId": "a65523c8-ea3d-4cfb-ada1-7aa8c137998b",
        "datablockId": "86848a71-de3d-4dd7-a1a7-78db1244ae9b",
        "version": "546",
        "payload": {
          "filters": [
            {
              "connectionOperator": "AND",
              "operator": "AND",
              "properties": {
                "immutable": false,
                "showInFrontend": true
              },
              "values": [
                {
                  "properties": {
                    "showInFrontend": true,
                    "immutable": false
                  },
                  "column": "AI_FLAG",
                  "operator": "IN",
                  "values": [
                    "Yes"
                  ],
                  "cachedLabels": {},
                  "isDatablockFilter": false,
                  "connectionOperator": "AND",
                  "isNucleusFilter": true,
                  "filterBlockId": "runtimeFilterBlock",
                  "isEntryKeyFilter": false,
                  "isFilledFromContext": true
                },
                {
                  "properties": {
                    "showInFrontend": true,
                    "immutable": false
                  },
                  "column": "DEAL_STATUS",
                  "operator": "NOT_IN",
                  "values": [
                    "Cancelled"
                  ],
                  "cachedLabels": {},
                  "isDatablockFilter": false,
                  "connectionOperator": "AND",
                  "isNucleusFilter": true,
                  "filterBlockId": "runtimeFilterBlock",
                  "isEntryKeyFilter": false,
                  "isFilledFromContext": true
                }
              ],
              "filterBlockId": "runtimeFilterBlock",
              "isFilledFromContext": false
            }
          ],
          "sortSteps": [],
          "parameterValues": [
            {
              "parameter": "IP_CURRENCY",
              "values": [
                "EUR"
              ],
              "properties": {
                "immutable": false
              },
              "isDatablockParameterValues": false,
              "isNucleusParameterValue": true
            },
            {
              "parameter": "IP_ACCOUNT_SELECTION",
              "values": [
                "0000163611"
              ],
              "properties": {
                "immutable": false
              },
              "isDatablockParameterValues": false,
              "isNucleusParameterValue": true
            },
            {
              "parameter": "IP_DASHBOARD_TYPE",
              "values": [
                "SINGLE_CUSTOMER"
              ],
              "properties": {
                "immutable": false
              },
              "isDatablockParameterValues": false,
              "isNucleusParameterValue": true
            }
          ],
          "columns": [
            "ORDER",
            "TYPE_SKU",
            "ACTIVE_ACV_RESTRICTED",
            "DEAL_STATUS",
            "AI_FLAG",
            "ITEM_PAST_CURRENT_FUTURE",
            "MATERIAL",
            "MATERIAL_ID_UNPADDED",
            "CUSTOMER_ID",
            "CUSTOMER"
          ],
          "offset": 0,
          "limit": 50
        },
        "provenance": {
          "source": "existing captured ai360-payload.js builder (Nov12/Nov22) + current546 metadata",
          "dataValidation": "current546 real replay",
          "profile": "aiContracts",
          "helper": "/private/tmp/one360-remap-20261129/claude-scripts-staged/one360-datablock-compat.js",
          "alterations": [
            "identity columns fromcurrentmetadata",
            "limit50"
          ]
        }
      },
      "aliases": {},
      "requiredFields": [
        "ORDER",
        "TYPE_SKU",
        "ACTIVE_ACV_RESTRICTED",
        "DEAL_STATUS",
        "AI_FLAG",
        "ITEM_PAST_CURRENT_FUTURE",
        "MATERIAL",
        "MATERIAL_ID_UNPADDED",
        "CUSTOMER_ID",
        "CUSTOMER"
      ],
      "requiresAccount": true,
      "allowGu": false,
      "allowAllSa": false,
      "allowAllMetrics": false,
      "paginate": true,
      "pageSize": 50,
      "paginationVerified": true,
      "dataVerified": true,
      "responseSchemaVerified": true,
      "provenance": {
        "source": "existing captured ai360-payload.js builder (Nov12/Nov22) + current546 metadata",
        "dataValidation": "current546 real replay",
        "profile": "aiContracts",
        "helper": "/private/tmp/one360-remap-20261129/claude-scripts-staged/one360-datablock-compat.js",
        "alterations": [
          "identity columns fromcurrentmetadata",
          "limit50"
        ]
      }
    }
  }
};function freeze(o){if(o&&typeof o==='object'){Object.values(o).forEach(freeze);Object.freeze(o);}return o;}return freeze(data);});
