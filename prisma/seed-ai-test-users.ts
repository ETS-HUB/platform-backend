import 'dotenv/config';
import {
  PrismaClient,
  Role,
  ExperienceLevel,
  LearningStyle,
} from '@prisma/client';
import { PrismaPg } from '@prisma/adapter-pg';
import { Pool } from 'pg';
import * as bcrypt from 'bcrypt';

const pool = new Pool({ connectionString: process.env.DATABASE_URL });
const adapter = new PrismaPg(pool);
const prisma = new PrismaClient({ adapter });

async function main() {
  console.log('🌱 Creating AI Study Buddy test users...');

  // Create FREE tier student
  const freeStudentPassword = await bcrypt.hash('student123', 10);
  const freeStudent = await prisma.user.upsert({
    where: { email: 'student.free@ets.com' },
    update: {},
    create: {
      email: 'student.free@ets.com',
      password: freeStudentPassword,
      firstName: 'Free',
      lastName: 'Student',
      role: Role.STUDENT,
    },
  });

  await prisma.studentProfile.upsert({
    where: { userId: freeStudent.id },
    update: { accountTier: 'FREE' },
    create: {
      userId: freeStudent.id,
      goal: 'Full Stack Developer',
      trackSlug: 'frontend',
      experienceLevel: ExperienceLevel.BEGINNER,
      learningStyle: LearningStyle.VISUAL,
      weeklyHours: 10,
      accountTier: 'FREE', // 10 generations, 50 chat messages per month
    },
  });
  console.log(`✅ FREE tier student: ${freeStudent.email} / student123`);

  // Create PREMIUM tier student
  const premiumStudentPassword = await bcrypt.hash('premium123', 10);
  const premiumStudent = await prisma.user.upsert({
    where: { email: 'student.premium@ets.com' },
    update: {},
    create: {
      email: 'student.premium@ets.com',
      password: premiumStudentPassword,
      firstName: 'Premium',
      lastName: 'Student',
      role: Role.STUDENT,
    },
  });

  await prisma.studentProfile.upsert({
    where: { userId: premiumStudent.id },
    update: { accountTier: 'PREMIUM' },
    create: {
      userId: premiumStudent.id,
      goal: 'Senior Backend Developer',
      trackSlug: 'backend',
      experienceLevel: ExperienceLevel.INTERMEDIATE,
      learningStyle: LearningStyle.HANDS_ON,
      weeklyHours: 20,
      accountTier: 'PREMIUM', // 100 generations, 500 chat messages per month
    },
  });
  console.log(`✅ PREMIUM tier student: ${premiumStudent.email} / premium123`);

  console.log('\n🎉 AI Study Buddy test users created!');
  console.log('\nTest accounts for AI Study Buddy:');
  console.log('  Admin:            admin@ets.com / admin123');
  console.log('  FREE Student:     student.free@ets.com / student123');
  console.log('  PREMIUM Student:  student.premium@ets.com / premium123');
  console.log(
    '\nFREE tier limits:    10 generations, 50 chat messages per month',
  );
  console.log(
    'PREMIUM tier limits: 100 generations, 500 chat messages per month',
  );
}

main()
  .catch((e) => {
    console.error(e);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
