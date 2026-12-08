"""Store blocked personal data outside the active tables."""

from alembic import op
import sqlalchemy as sa

revision = "0045_privacy_blocks"
down_revision = "0044_chat_attachments"
branch_labels = None
depends_on = None


def upgrade():
    op.create_table(
        "privacy_blocks",
        sa.Column("id", sa.Uuid(), primary_key=True),
        sa.Column("account_id", sa.Uuid(), nullable=False),
        sa.Column("reason", sa.String(30), nullable=False),
        sa.Column("privacy_state", sa.String(12), nullable=False),
        sa.Column("blocked_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("destruction_due_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("retry_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("hold_reference", sa.String(200)),
        sa.Column("attempts", sa.Integer(), nullable=False),
        sa.Column("phase", sa.String(20), nullable=False),
        sa.Column("records", sa.JSON(), nullable=False),
        sa.Column("files", sa.JSON(), nullable=False),
    )
    op.create_index("ix_privacy_blocks_account_id", "privacy_blocks", ["account_id"])
    op.create_index("ix_privacy_blocks_destruction_due_at", "privacy_blocks", ["destruction_due_at"])


def downgrade():
    op.execute("""
        DO $$ BEGIN
            IF EXISTS (SELECT 1 FROM privacy_blocks) THEN
                RAISE EXCEPTION 'Cannot remove privacy storage while blocked records exist';
            END IF;
        END $$;
    """)
    op.drop_table("privacy_blocks")
