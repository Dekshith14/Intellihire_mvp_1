
import java.util.*;
import java.util.stream.*;
import java.lang.reflect.*;

class Solution {
    public int solution(int x) {
        return x * 2;
    }
}

public class Main {
    public static void main(String[] args) {
        try {
            String rawInput = "5";
            Solution sol = new Solution();
            
            Method method = Arrays.stream(Solution.class.getMethods())
                .filter(m -> m.getName().equals("solution"))
                .findFirst()
                .orElse(null);
                
            if (method == null) {
                System.err.println("No 'solution' method found");
                System.exit(1);
            }
            
            Class<?>[] pTypes = method.getParameterTypes();
            Object arg = null;
            if (pTypes.length > 0) {
                Class<?> pt = pTypes[0];
                if (pt == int[].class) {
                    String content = rawInput.replace("[", "").replace("]", "").trim();
                    if (content.isEmpty()) {
                        arg = new int[0];
                    } else {
                        arg = Arrays.stream(content.split(","))
                                    .map(String::trim)
                                    .mapToInt(Integer::parseInt)
                                    .toArray();
                    }
                } else if (pt == String[].class) {
                    String content = rawInput.replace("[", "").replace("]", "").trim();
                    if (content.isEmpty()) {
                        arg = new String[0];
                    } else {
                        arg = Arrays.stream(content.split(","))
                                    .map(String::trim)
                                    .toArray(String[]::new);
                    }
                } else if (pt == int.class || pt == Integer.class) {
                    arg = Integer.parseInt(rawInput);
                } else {
                    arg = rawInput;
                }
            }
            
            Object result = (pTypes.length > 0) ? method.invoke(sol, arg) : method.invoke(sol);
            System.out.println(result);
            
        } catch (Exception e) {
            e.printStackTrace();
        }
    }
}
