UPDATE users
SET role = 'group_buy_cs', updated_at = now()
WHERE lower(email) = 'joe@helpfulhomedesign.com.hk';
