"""Set or release a hold from the restricted operations environment."""

import argparse
from uuid import UUID

from sqlalchemy import select

from app.database import SessionLocal
from app.models import AuditAction, PrivacyBlock
from app.repositories.audit_repository import AuditRepository
from app.services.audit_service import AuditService


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("action", choices=("hold", "release"))
    parser.add_argument("block_id", type=UUID)
    parser.add_argument("approver_id", type=UUID, help="Account ID of the approving privacy operator")
    parser.add_argument("reference", help="Opaque reference to the approval or case")
    args = parser.parse_args()
    if not args.reference.strip() or len(args.reference) > 200:
        parser.error("Provide a reference of 1–200 characters")

    with SessionLocal.begin() as session:
        block = session.scalar(select(PrivacyBlock).where(PrivacyBlock.id == args.block_id).with_for_update())
        if block is None:
            parser.error("Block does not exist")
        if args.action == "release" and block.hold_reference != args.reference:
            parser.error("Reference does not match the current hold")
        block.hold_reference = args.reference if args.action == "hold" else None
        AuditService(AuditRepository(session)).record(
            args.approver_id, None, AuditAction.UPDATE, f"privacy_hold_{args.action}", block.id
        )


if __name__ == "__main__":
    main()
