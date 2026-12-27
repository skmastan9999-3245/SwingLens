package com.swinglens;
import javax.swing.*;
import java.awt.*;
import java.util.concurrent.*;
public final class Runner {
 public static void main(String[] args) throws Exception {
  if (args.length == 1 && args[0].equals("--self-test")) {
   try (var pool = Executors.newVirtualThreadPerTaskExecutor()) {
    if (pool.submit(() -> 42).get() != 42) throw new IllegalStateException("Executor failed");
   }
   System.out.println("Java runtime self-test passed"); return;
  }
  SwingUtilities.invokeLater(() -> {
   JFrame frame = new JFrame("SwingLens V9 Runner");
   frame.setDefaultCloseOperation(JFrame.EXIT_ON_CLOSE);
   JPanel panel = new JPanel(new BorderLayout(8,8));
   panel.setBorder(BorderFactory.createEmptyBorder(20,20,20,20));
   JLabel status = new JLabel("Java runtime ready; scanner not connected");
   status.getAccessibleContext().setAccessibleName("Runner connection status");
   panel.add(status, BorderLayout.CENTER);
   frame.setContentPane(panel); frame.setSize(520,160); frame.setLocationRelativeTo(null); frame.setVisible(true);
  });
 }
}