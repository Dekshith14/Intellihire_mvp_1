import asyncio
from sqlalchemy import select
from database import AsyncSessionLocal
from models import Interview

async def main():
    async with AsyncSessionLocal() as session:
        token = "7400b36d-c7ea-41fb-94c0-f6599e433276"
        result = await session.execute(select(Interview).where(Interview.invite_token == token))
        interview = result.scalar_one_or_none()
        if interview:
            with open("new_int_id.txt", "w") as f:
                f.write(str(interview.id))
            print("Wrote to new_int_id.txt")
        else:
            print("Interview not found.")

if __name__ == "__main__":
    asyncio.run(main())
