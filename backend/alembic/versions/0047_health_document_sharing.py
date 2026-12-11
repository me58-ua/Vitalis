"""Store original filenames and per-professional document shares."""

import sqlalchemy as sa
from alembic import op

revision = "0047_health_document_sharing"
down_revision = "0046_profile_photos_s3"
branch_labels = None
depends_on = None


def upgrade():
    op.add_column("health_documents", sa.Column("filename", sa.String(255), nullable=True))
    op.create_table(
        "health_document_shares",
        sa.Column("document_id", sa.Uuid(), sa.ForeignKey("health_documents.id", ondelete="CASCADE"), primary_key=True),
        sa.Column("professional_id", sa.Uuid(), sa.ForeignKey("users.id", ondelete="CASCADE"), primary_key=True),
    )
    op.create_index("ix_health_document_shares_professional_id", "health_document_shares", ["professional_id"])


def downgrade():
    op.drop_table("health_document_shares")
    op.drop_column("health_documents", "filename")
