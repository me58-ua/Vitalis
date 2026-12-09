# Vitalis — Data Retention, Blocking and Erasure Policy

**Status:** Implementation policy for Codex  
**Scope:** Vitalis backend, PostgreSQL data model, S3-compatible object storage, background workers, privacy APIs and audit logging  
**Primary legal basis:** Regulation (EU) 2016/679 (GDPR) and Organic Law 3/2018 of 5 December on Personal Data Protection and Digital Rights Guarantee (LOPDGDD)  
**Key provisions:** GDPR Articles 5, 6, 9, 15–22, 25, 32 and 17; LOPDGDD Articles 7 and 32 and Additional Provision 17  

> **Implementation constraint:** this policy must not claim automatic legal compliance. Retention periods, clinical-record obligations, sector-specific rules and disclosure requests must be reviewed by the data controller and, where applicable, by a qualified data protection professional before production deployment.

## 1. Purpose

This policy defines how Vitalis shall implement the blocking, restricted retention, access control and destruction of personal and health-related data after a rectification or erasure request.

Article 32(1) of the LOPDGDD requires the data controller to block personal data when it proceeds to rectify or erase them. Blocking means that the data cannot be processed, including visualised, except in the legally permitted circumstances. Article 32(2) states that blocked data remain available to certain public authorities, judges and courts during the period necessary to determine potential liabilities arising from the processing.

This policy distinguishes three data states:

| State | Meaning | Ordinary application access | AI processing | Destruction |
|---|---|---:|---:|---|
| `ACTIVE` | Data may be processed for its original purpose | Allowed according to authorisation rules | Allowed only with valid consent and purpose | Not applicable |
| `BLOCKED` | Data are subject to rectification or erasure and must not be processed | Prohibited | Prohibited | Scheduled according to the applicable retention rule |
| `ERASED` or `ANONYMISED` | Data have been permanently deleted or irreversibly anonymised | Prohibited | Prohibited | Completed |

A record may be blocked without being physically deleted. A record may also be erased or anonymised when no restricted-retention obligation applies.

## 2. Legal interpretation

### 2.1 GDPR principles

Vitalis shall apply the following GDPR principles:

- **Lawfulness, fairness and transparency** (Article 5(1)(a)): processing must have a valid legal basis and patients must receive clear information about the use of their data.
- **Purpose limitation** (Article 5(1)(b)): health data collected for profile creation, care coordination or risk indicators shall not be reused for incompatible purposes.
- **Data minimisation** (Article 5(1)(c)): only data necessary for each purpose shall be processed and retained.
- **Storage limitation** (Article 5(1)(e)): data shall be kept in a form permitting identification no longer than necessary.
- **Integrity and confidentiality** (Article 5(1)(f)): access to health data shall be restricted by role, ownership, consent scope and need-to-know.
- **Accountability** (Article 5(2)): Vitalis shall retain evidence of consent, access, blocking, restricted disclosure and destruction decisions.

### 2.2 Health data and consent

Health-related data are special categories of personal data under Article 9 GDPR. Vitalis shall not process health data for risk indicators or share them with a professional unless an applicable legal basis exists.

For the current academic prototype, the intended legal basis is the patient’s explicit consent, in particular:

- Consent to share health information with authorised professionals.
- Consent to process health data for the generation of informative risk indicators.

These consents shall remain independent. Withdrawal of one consent shall not automatically withdraw the other.

### 2.3 Right to erasure

Article 17 GDPR establishes the right to erasure. However, erasure is not absolute. Vitalis may retain or restrict data where an exception applies, including compliance with a legal obligation, establishment, exercise or defence of legal claims, or archiving purposes permitted by law.

Therefore, Vitalis shall implement **blocking plus restricted retention**, rather than assuming that every erasure request requires immediate physical deletion.

### 2.4 LOPDGDD Article 32

Article 32 LOPDGDD requires blocking when data are rectified or erased. The implementation shall ensure that blocked data are excluded from ordinary processing and cannot be accessed through normal application routes.

Blocked data may remain stored in a restricted form only where necessary to determine potential liabilities or comply with an applicable legal obligation. The retention period shall not be invented arbitrarily: it must be configured according to the applicable legal, contractual, clinical, accounting and dispute-resolution requirements.

### 2.5 Minors

Under Article 7 LOPDGDD, a minor aged 14 or over may consent to the processing of their personal data. For minors under 14, consent must be given by the holder of parental responsibility or guardianship.

The current Vitalis prototype is intended for adult users. A production deployment shall implement age verification and a parental-consent workflow before allowing registration or health-data processing by users under 14.

### 2.6 Health research

Additional Provision 17 LOPDGDD concerns the processing of health-related and genetic data, particularly in the context of health and biomedical research. It does not automatically authorise every health-data processing activity.

Vitalis shall not use patient data for research, model training, secondary analysis or clinical studies unless a separate legal basis, informed consent mechanism and governance process are implemented.

## 3. Data categories

The following categories shall be supported by the privacy and erasure services.

| ID | Category | Examples | Initial action on erasure | Restricted-retention rule |
|---|---|---|---|---|
| `ACCOUNT_IDENTITY` | Identification and contact data | Name, email, username, phone number, address, profile photo | Block or anonymise | Retain only the minimum data required for accountability |
| `HEALTH_PROFILE` | Patient-reported health information | Allergies, medication, habits, sleep, physical activity, family history | Block | Retain only where a separate legal or accountability obligation applies |
| `ONBOARDING_STATE` | Conversational onboarding state | Pending answers, extracted draft values, conversation progress | Delete immediately or block and delete at the end of the retention period | No long-term retention unless required for accountability |
| `RISK_INDICATOR` | Calculated risk indicators and explanations | BMI, AUDIT-C, tobacco, sedentary behaviour, sleep, family-history indicators | Block | Retain only where necessary for accountability or dispute resolution |
| `MEDICAL_DOCUMENT` | Uploaded medical documents | Reports, test results, images, PDFs | Move to restricted storage and block | Retain according to the applicable legal or clinical-record rule |
| `APPOINTMENT_RECORD` | Appointment metadata | Date, professional, modality, status, cancellation reason | Block or anonymise | Retain for accountability and dispute resolution |
| `CLINICAL_NOTE` | Professional-created notes | Private notes, shared notes, diagnosis | Block | Retain according to the applicable clinical-record or accountability rule |
| `PRESCRIPTION_DOCUMENT` | Prescription attachment | PDF, JPEG or PNG document | Move to restricted storage and block | Retain according to the applicable retention rule |
| `CHAT_MESSAGE` | Chat text and metadata | Message content, sender, timestamp, read status | Block or anonymise | Retain only where necessary for accountability or dispute resolution |
| `CHAT_ATTACHMENT` | Chat file | PDF, JPEG or PNG attachment | Move to restricted storage and block | Retain according to the applicable retention rule |
| `AUDIT_RECORD` | Audit metadata | Actor, action, affected resource, timestamp | Do not erase if required for accountability | Retain in restricted form according to the audit retention rule |
| `CONSENT_RECORD` | Consent evidence | Consent type, scope, timestamp, withdrawal event | Retain as evidence | Retain according to the accountability retention rule |

## 4. Blocking rules

### 4.1 Rectification

When a patient requests rectification:

1. Validate that the requester owns the affected record.
2. Apply the correction to the active record.
3. Create a blocked copy or blocked historical version of the superseded value.
4. Record the rectification event, affected field, previous value reference, corrected value reference, requester, timestamp and destruction date for the blocked version.
5. Exclude the blocked version from ordinary queries, exports, dashboards, notifications, AI processing and professional access.
6. Retain the blocked version only for the period necessary to demonstrate the correction and preserve accountability.

The corrected value shall remain available for the legitimate purpose for which it was provided.

### 4.2 Erasure

When a patient requests erasure:

1. Validate that the requester owns the account or affected resource.
2. Identify all affected data categories and related files.
3. Revoke ordinary access immediately.
4. Block structured records in PostgreSQL.
5. Copy affected files to restricted storage before removing or deleting active copies.
6. Record the blocking event, affected categories, destruction date and responsible process.
7. Exclude blocked records from all ordinary processing.
8. Schedule destruction when the applicable retention period expires.

Erasure shall not delete audit records or consent evidence if those records are required for accountability. However, audit records shall not expose the content of messages, medical documents or other sensitive data.

### 4.3 Prohibited processing

While a record is in the `BLOCKED` state, Vitalis shall not:

- Display it in patient, professional or administrator interfaces.
- Include it in exports, reports, notifications or search results.
- Use it to calculate new risk indicators.
- Use it as input to AI onboarding, recommendations, summaries or any other AI feature.
- Grant professional access through appointment participation or data-sharing consent.
- Allow administrators to browse its content as part of normal administration.
- Restore it through ordinary database queries or object-storage requests.

## 5. PostgreSQL implementation

### 5.1 Required fields

Every blockable entity shall include, where applicable:

```text
privacy_state            VARCHAR NOT NULL DEFAULT 'ACTIVE'
blocked_at               TIMESTAMPTZ NULL
blocked_by_account_id    BIGINT NULL
blocked_reason           VARCHAR NULL
restricted_until         TIMESTAMPTZ NULL
destruction_due_at       TIMESTAMPTZ NULL
erased_at                TIMESTAMPTZ NULL
anonymised_at            TIMESTAMPTZ NULL
```

Allowed values for `privacy_state`:

```text
ACTIVE
BLOCKED
ERASED
ANONYMISED
```

### 5.2 Query restrictions

Every repository query that returns patient-facing, professional-facing, administrative, analytical, notification or AI data shall exclude records whose `privacy_state` is not `ACTIVE`, unless the query is explicitly part of an authorised restricted-access workflow.

Recommended implementation:

```python
ACTIVE_PRIVACY_FILTER = PrivacyState.ACTIVE
```

Repositories shall provide separate methods for:

- Ordinary active-data access.
- Restricted administrative or legal access.
- Destruction and retention management.

Services shall not bypass repository filters by writing direct SQL.

### 5.3 Onboarding state

`onboarding_state` shall be deleted immediately when the associated account is erased, unless a legal or accountability exception is documented.

If deletion is deferred, the record shall be marked as `BLOCKED`, excluded from all processing and assigned a destruction date.

### 5.4 Health-profile data

Health-profile records shall be blocked, not silently retained as active data.

If the patient has granted AI-processing consent, that consent shall not override an erasure request. Blocked health-profile data shall not be used to calculate new indicators.

### 5.5 Audit and consent records

Audit records shall preserve:

- Actor identifier or pseudonymous identifier.
- Role.
- Action.
- Affected resource type and identifier.
- Timestamp.
- Blocking, disclosure or destruction event.
- Legal basis or authorisation reference, where applicable.

Audit records shall not contain:

- Message content.
- Medical-document content.
- Health-profile values.
- Prescription content.
- Full unredacted personal identifiers where pseudonymous identifiers are sufficient.

## 6. Object storage implementation

### 6.1 Storage separation

Vitalis shall use two logically and physically separated storage areas:

| Area | Purpose | API credential | Access |
|---|---|---|---|
| Active storage | Files actively used by the application | Regular Vitalis storage credential | Read, write and delete active objects according to application rules |
| Restricted storage | Blocked files pending destruction or legal retention | Restricted-storage credential | Access limited to the blocking and destruction workflow |

The recommended Backblaze B2 configuration is:

- One active bucket for normal application files.
- One separate private restricted bucket for blocked files.
- One dedicated restricted application key limited to the restricted bucket.
- No regular Vitalis API credential with access to the restricted bucket.

A prefix inside the same bucket may be used only if the provider enforces prefix-level access restrictions through the credential. A folder-like prefix is not sufficient if the regular credential can list, read, copy or delete objects under that prefix.

Backblaze B2 application keys can restrict access to a bucket or a file-name prefix. The policy shall not rely on application-level checks alone.

### 6.2 Required configuration

The following settings shall be supported through environment configuration:

```text
S3_BUCKET_NAME
RESTRICTED_STORAGE_BUCKET
RESTRICTED_STORAGE_ENDPOINT
RESTRICTED_STORAGE_ACCESS_KEY_ID
RESTRICTED_STORAGE_SECRET_ACCESS_KEY
BLOCKED_OBJECT_RETENTION_DAYS
BLOCKED_OBJECT_DESTRUCTION_BATCH_SIZE
```

The application shall fail safely at startup if restricted storage is enabled but its configuration is incomplete.

### 6.3 Object metadata

For every blocked object, PostgreSQL shall store:

```text
original_object_key
original_bucket
original_version_id
restricted_object_key
restricted_bucket
restricted_version_id
integrity_checksum
blocked_at
destruction_due_at
blocking_reason
related_entity_type
related_entity_id
```

The object-storage adapter shall support:

- Copying an object and its relevant versions to restricted storage.
- Verifying restricted-copy integrity.
- Deleting active object versions only after restricted-copy verification.
- Deleting restricted object versions when the destruction date expires.
- Preventing deletion of the only existing copy.

### 6.4 Versioning

If object versioning is enabled, a normal delete operation may create a delete marker rather than permanently removing all versions. Therefore, the deletion workflow shall explicitly enumerate and delete the relevant object versions by version identifier.

The workflow shall never assume that one delete request removes every historical version.

## 7. Blocking workflow

### 7.1 File blocking

When a medical document, chat attachment or prescription document must be blocked:

1. Identify the active object and all relevant versions.
2. Copy each relevant version to the restricted bucket using the restricted-storage credential.
3. Calculate and store an integrity checksum for each restricted copy.
4. Verify that the restricted copy can be retrieved using the restricted-storage credential.
5. Store the restricted-object metadata in PostgreSQL.
6. Revoke ordinary access to the active object.
7. Delete the active object versions only after successful restricted-copy verification.
8. Mark the related database record as `BLOCKED`.
9. Schedule destruction using `destruction_due_at`.

If restricted-copy verification fails:

- Do not delete the active object.
- Keep the active object inaccessible through ordinary application routes.
- Mark the blocking operation as pending or failed.
- Retry through a background worker.
- Record the failure in the audit log.

### 7.2 Structured-data blocking

When structured data must be blocked:

1. Set `privacy_state = 'BLOCKED'`.
2. Set `blocked_at` and `blocked_by_account_id`.
3. Set `blocked_reason`.
4. Calculate `restricted_until` and `destruction_due_at`.
5. Revoke related active access grants.
6. Invalidate or restrict related caches, search indexes, exports and background jobs.
7. Create an audit record.

### 7.3 Account erasure

Account erasure shall trigger the following sequence:

1. Mark the account as pending erasure.
2. Revoke active sessions and refresh tokens.
3. Revoke active professional-sharing and AI-processing consents.
4. Block or delete `onboarding_state`.
5. Block health-profile data, risk indicators, medical documents, chat messages and related attachments.
6. Block or anonymise appointment records, clinical notes and prescription documents according to their retention rules.
7. Copy affected files to restricted storage and verify the copies.
8. Remove active files only after restricted-copy verification.
9. Record the erasure request and blocking events in the audit log.
10. Schedule destruction for each affected data category.

The patient shall receive a clear response explaining that:

- Ordinary access to their data has been revoked.
- Some records may be retained in restricted form for legal, accountability or clinical-record purposes.
- The applicable destruction date depends on the data category and legal retention rule.

## 8. Destruction workflow

### 8.1 Scheduled destruction

A background worker shall periodically identify blocked records whose `destruction_due_at` has expired.

For each eligible record, the worker shall:

1. Verify that no legal hold, pending investigation, dispute or separate retention obligation applies.
2. Delete the restricted object versions from the restricted bucket.
3. Delete or anonymise the corresponding PostgreSQL records.
4. Record the destruction event in the audit log.
5. Retain a minimal, non-sensitive destruction record for accountability.

### 8.2 Irreversibility

Once destruction is completed and no legal exception applies, the data shall not be recoverable through ordinary application routes, database queries or object-storage requests.

Backup procedures shall be defined separately. Expired blocked data shall be excluded from future backups. Restoration procedures shall ensure that blocked or destroyed records are not restored to ordinary application access.

### 8.3 Destruction audit

The destruction audit record shall include:

- Affected entity type and identifier.
- Data categories destroyed or anonymised.
- Destruction date and time.
- Responsible background process.
- Restricted object versions deleted.
- Verification result.
- Legal or policy rule applied.

It shall not include sensitive content.

## 9. Restricted access

### 9.1 No routine administrator access

Vitalis administrators shall not have routine access to blocked health data.

Administrators may:

- See that a record is blocked.
- See the blocking date and destruction date.
- Review audit metadata.
- Manage a legally authorised disclosure request.

Administrators shall not be able to:

- Browse blocked medical documents.
- Read blocked chat messages.
- View blocked health-profile values.
- Download blocked files through the normal application interface.
- Restore blocked data without an authorised and audited process.

### 9.2 Legally authorised disclosure

Any disclosure of blocked data shall require:

1. A documented request.
2. Verification of the requesting authority or legal basis.
3. Confirmation that the request falls within the exceptions permitted by Article 32 LOPDGDD.
4. Approval by the data protection responsible person.
5. Time-limited access or controlled disclosure.
6. An audit record containing the requester, legal basis, disclosed categories, timestamp and approval decision.

The system shall not provide a general-purpose administrator endpoint to download all blocked data.

## 10. Retention periods

### 10.1 No invented fixed period

Vitalis shall not hard-code a universal retention period for all health-related data.

The applicable retention period depends on:

- The data category.
- The purpose of processing.
- Applicable health-sector obligations.
- Contractual and accounting obligations.
- Tax obligations.
- Pending disputes or legal claims.
- Legal holds or investigations.
- Applicable clinical-record retention rules.

### 10.2 Prototype configuration

For the academic prototype:

- `BLOCKED_OBJECT_RETENTION_DAYS` shall be configurable.
- The default value shall be documented as an example configuration, not as a legal retention period.
- Each blocked record shall store its own `destruction_due_at`.
- The production deployment shall calculate this date from an approved retention policy.

### 10.3 Retention review

The data controller shall review the retention policy periodically and whenever:

- A new data category is introduced.
- A new external processor is added.
- Applicable legislation changes.
- A new clinical or administrative workflow is introduced.
- A legal hold, dispute or investigation begins.

## 11. Audit requirements

The following events shall be recorded:

| Event | Required information |
|---|---|
| Erasure requested | Requester, account, timestamp, requested scope |
| Rectification requested | Requester, affected record, timestamp, requested correction |
| Data blocked | Entity, categories, reason, destruction date, responsible process |
| File copied to restricted storage | Original object, restricted object, version IDs, checksum, verification result |
| Active file deleted | Object key, version IDs, related restricted copy, verification result |
| Restricted access granted | Requester, legal basis, authorised categories, approval, expiry |
| Restricted data accessed | Actor, legal basis, resource, timestamp |
| Data destroyed | Entity, categories, restricted versions deleted, timestamp, verification result |
| Destruction failed | Entity, reason, retry count, timestamp |

Audit records shall be immutable and read-only through the application.

## 12. API requirements

### 12.1 Patient privacy API

The following endpoints shall be implemented or verified:

```text
GET    /privacy/data
POST   /privacy/erasure-request
POST   /privacy/rectification-request
GET    /privacy/consents
PUT    /privacy/consents/{consent_type}
DELETE /privacy/consents/{consent_type}
```

`GET /privacy/data` shall allow the patient to obtain or request a copy of their personal data, subject to appropriate authentication and authorisation.

`POST /privacy/erasure-request` shall create an erasure request and trigger the blocking workflow.

`POST /privacy/rectification-request` shall create a rectification request and preserve a blocked version of the superseded data where applicable.

### 12.2 Authorisation

All privacy endpoints shall require:

- Valid authentication.
- Ownership of the affected account or resource.
- Role-based authorisation.
- Protection against duplicate submissions.
- Audit logging.

A patient shall not be able to request erasure or rectification for another patient.

### 12.3 Error handling

The API shall return explicit, non-sensitive error responses. It shall not reveal whether another account exists.

Example:

```json
{
  "detail": "PRIVACY_REQUEST_ALREADY_PENDING"
}
```

## 13. Testing requirements

The following tests shall be implemented before declaring the feature complete.

| Test ID | Scenario | Expected result |
|---|---|---|
| PRIV-01 | Patient requests account erasure | Account and related active data become inaccessible through ordinary routes |
| PRIV-02 | Erased account attempts to sign in | Authentication is rejected |
| PRIV-03 | Professional attempts to access erased patient data | Access is denied |
| PRIV-04 | Administrator attempts to browse blocked health data | Access is denied or limited to authorised metadata |
| PRIV-05 | Blocked health data are queried for risk indicators | No new indicator is calculated |
| PRIV-06 | Blocked file is requested through the normal download route | Access is denied |
| PRIV-07 | File is blocked | Restricted copy is created and verified before active deletion |
| PRIV-08 | Restricted-copy verification fails | Active file is not deleted and the operation is retried |
| PRIV-09 | Blocked object reaches its destruction date | Restricted versions and database records are deleted or anonymised |
| PRIV-10 | Rectification is requested | Corrected value remains available and superseded value is blocked |
| PRIV-11 | Consent is withdrawn | Future processing and professional access are prevented |
| PRIV-12 | Audit event is created | Blocking, access, disclosure and destruction events are recorded |
| PRIV-13 | Patient under 14 attempts to register | Registration or health-data processing requires parental consent |
| PRIV-14 | Duplicate erasure request is submitted | Duplicate request is rejected or idempotent |
| PRIV-15 | Backup restoration is performed | Blocked or destroyed records are not restored to ordinary access |

## 14. Prototype limitations

Patients and professionals can request account erasure from their profile after reviewing the restricted-retention notice and confirming. The frontend clears the browser session and shows an acknowledgment when the backend accepts the request. Field-level rectification is available through the privacy API. The current workflow moves covered records out of the active tables and into the restricted `privacy_blocks` table in the same transaction. The blocked table must be treated as sensitive in database access, logging and backup design. Onboarding state is cleared on account erasure.

The prototype applies one configurable period to blocked records and files, set to seven days by default. It blocks the appointment and chat records of an erased participant, including shared clinical notes and prescriptions. Category-specific clinical retention rules must be approved before using this workflow for real patients. The data-export endpoint covers the account, profile and core health records. Arbitrary clinical-record rectification, disclosure to authorities, guardian verification and privacy-aware backup restoration require separate procedures. Self-registration below age 14 is declined. Prescriptions and risk indicators retain their existing prototype limitations.

### 14.1 Backend setup

1. Copy the new restricted-storage fields from [the backend environment example](../backend/.env.example) to `backend/.env` or to the deployed backend environment. Keep the existing active bucket settings. Set `RESTRICTED_STORAGE_BUCKET`, `RESTRICTED_STORAGE_ENDPOINT`, `RESTRICTED_STORAGE_ACCESS_KEY_ID` and `RESTRICTED_STORAGE_SECRET_ACCESS_KEY`. Set `RESTRICTED_STORAGE_REGION` when the restricted bucket uses a different region. Give each key access only to its own private bucket, including the version listing and deletion permissions the worker needs.
2. With both buckets configured, run `alembic upgrade head` online and restart the backend. Migration `0046_profile_photos_s3` copies existing PostgreSQL photos to the applicable bucket and verifies each copy before removing the database blobs. Existing files from a previous filesystem deployment must already be present in the active bucket under their original keys. If the restricted settings are entirely absent, an erasure can revoke database access, but file transfers remain pending and active objects are preserved.
3. Keep the restricted bucket free of lifecycle rules that would delete blocked files before the worker's approved destruction date. `BLOCKED_DATA_PURGE_ENABLED=false` pauses destruction while leaving file blocking active. Dates are assigned when records are blocked. A later change to `BLOCKED_OBJECT_RETENTION_DAYS` affects new blocks.
4. An authorised operator can place a hold from the restricted operations environment with `python -m app.scripts.privacy_hold hold BLOCK_ID APPROVER_ID CASE_REFERENCE`. Use `release` with the same block and reference after approval to resume eligibility. The command records the hold or release in audit. There is no ordinary application endpoint for viewing or releasing blocked content.

## 15. Implementation acceptance criteria

Codex shall consider the implementation complete only when all the following conditions are met:

1. Blocked data cannot be accessed through ordinary application routes.
2. Blocked data cannot be used for AI processing or new risk calculations.
3. Administrators do not have routine access to blocked health content.
4. Files are copied to restricted storage and verified before active deletion.
5. The system never deletes the only existing copy of a file.
6. Object versions are handled explicitly when versioning is enabled.
7. Blocked records have a configurable destruction date.
8. A background worker can destroy eligible blocked records.
9. All blocking, restricted access, disclosure and destruction events are audited.
10. Privacy APIs enforce authentication, ownership and role-based authorisation.
11. Tests cover the scenarios defined in section 13.
12. Documentation distinguishes between blocking, restricted retention and irreversible destruction.
