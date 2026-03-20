import asyncio
from sqlalchemy import text
from database import AsyncSessionLocal

SQL = """
ALTER TABLE coding_questions ADD COLUMN IF NOT EXISTS interview_id UUID REFERENCES interviews(id) ON DELETE CASCADE;
ALTER TABLE coding_questions ADD COLUMN IF NOT EXISTS selected BOOLEAN DEFAULT false;
-- Also ensure created_by has the correct reference if it was missed
ALTER TABLE coding_questions DROP CONSTRAINT IF EXISTS coding_questions_created_by_fkey;
ALTER TABLE coding_questions ADD CONSTRAINT coding_questions_created_by_fkey FOREIGN KEY (created_by) REFERENCES users(id) ON DELETE SET NULL;
"""

async def run_migration():
    print("Fixing coding_questions columns...")
    async with AsyncSessionLocal() as session:
        for statement in SQL.split(";"):
            stmt = statement.strip()
            if not stmt:
                continue
            try:
                await session.execute(text(stmt))
                print(f"Executed: {stmt[:60]}...")
            except Exception as e:
                print(f"Error executing statement: {e}")
        await session.commit()
    print("Migration complete.")

if __name__ == "__main__":
    asyncio.run(run_migration())
