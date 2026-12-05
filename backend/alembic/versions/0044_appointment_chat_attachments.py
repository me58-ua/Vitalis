"""Store attachments on video appointment chat messages."""
import sqlalchemy as sa
from alembic import op

revision = "0044_chat_attachments"
down_revision = "0043_user_profile_photos"
branch_labels = None
depends_on = None


def upgrade():
    op.add_column("chat_messages", sa.Column("file_key", sa.Text()))
    op.add_column("chat_messages", sa.Column("file_name", sa.Text()))
    op.add_column("chat_messages", sa.Column("content_type", sa.Text()))
    op.add_column("chat_messages", sa.Column("file_size", sa.Integer()))


def downgrade():
    for column in ("file_size", "content_type", "file_name", "file_key"):
        op.drop_column("chat_messages", column)
